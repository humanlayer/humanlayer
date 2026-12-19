// Sends task files to the cloud, one result per file: text through artifacts/upsert, anything else
// through a PUT to a signed URL. A host says how it calls the API, what the cloud already has, and
// which errors end a file's upload.

import { createHash } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import { type FileHandle, lstat, open } from 'node:fs/promises'

import {
	type Backoff,
	classifyRpcError,
	type DaemonRequest,
	type DaemonResponse,
	errorMessage,
	isRetry,
	Outbox,
	type QueueItem,
	type RpcErrorAction,
	sha256Hex,
	timeout,
} from '@humanlayer/session-sdk-base'

import { frontmatter } from './frontmatter.ts'
import { ohash } from './hash.ts'
import { getMimeType, isTextFile, MAX_ARTIFACT_TEXT_BYTES } from './rules.ts'
import { FileStorageError } from './storage-error.ts'

/** Tries per file on a 5xx or a network error. After that the file waits for the next scan. */
const TRIES = 5

/**
 * The largest binary file sent: the PUT body is read into memory, and Node's readFile throws above
 * this. Without the check the server would save the row and the read would fail after it.
 */
const MAX_UPLOAD_BYTES = 2 ** 31 - 1

const LINK = 'it is a link, and links are not followed'

export interface TaskFile {
	/** Its path in the task folder, with forward slashes. */
	readonly name: string
	/** Where it is on disk. */
	readonly path: string
}

/** The tool call behind an upload, for the operations log. */
export interface UploadOperation {
	readonly type: NonNullable<DaemonRequest<'artifacts/upsert'>['operationType']>
	/** The tool's input. The uploader leaves out `content`: the request has the file's content already. */
	readonly contents: Record<string, unknown>
}

export type UploadResult =
	/** `isStale`: the file changed in the meantime, so the cloud has the version before. */
	| { status: 'saved'; artifactId: string; designQuestionsResolved?: boolean; isStale: boolean }
	/** The cloud has this content. A host that doesn't keep artifact IDs reports none. */
	| { status: 'unchanged'; artifactId?: string; isStale: boolean }
	/** Too large, no permission, and the like. Not sent again until the file changes. */
	| { status: 'refused'; reason: string }
	/** Out of tries. The next send tries again. */
	| { status: 'failed'; reason: string }
	/** There is no file at the path. */
	| { status: 'missing' }

export interface SavedUpload {
	artifactId: string
	designQuestionsResolved?: boolean
	/** The cloud saved nothing, because the file is an old copy of an artifact that moved to another path. */
	isStaleCopy?: boolean
}

/** What was read from disk. */
export interface FileVersion {
	/** What the cloud stores as the file's hash. */
	readonly hash: string
	/** Its `fileVersion`, taken before the read. */
	readonly mtimeSize: string
}

type UploadRequest = DaemonRequest<'artifacts/requestUpload'>

/** The calls for a server that saves a file after its bytes are stored, so a row never lacks them. */
export interface SaveAfterUploadCalls {
	requestUpload(body: UploadRequest): Promise<DaemonResponse<'artifacts/requestUpload'>>
	saveUpload(body: UploadRequest): Promise<DaemonResponse<'artifacts/saveUpload'>>
}

export interface UploaderHost {
	readonly taskId: string
	readonly sessionId: string
	/** Aborts calls in flight. */
	readonly signal?: AbortSignal
	readonly backoff?: Backoff
	/** A slow file doesn't hold up the others. Without it, files wait for each other in one queue. */
	readonly inParallel?: boolean
	readonly log: (line: string) => void
	upsert(body: DaemonRequest<'artifacts/upsert'>): Promise<DaemonResponse<'artifacts/upsert'>>
	createUpload(body: DaemonRequest<'artifacts/createUpload'>): Promise<DaemonResponse<'artifacts/createUpload'>>
	/** Read for each file. Undefined unless the server's heartbeat lists `saveAfterUpload`. */
	saveAfterUpload?(): SaveAfterUploadCalls | undefined
	/** What to log for a file that no tool call names. */
	operationFor(file: TaskFile): UploadOperation
	/** Whether the cloud has this content already. `hash` reads the file. */
	findSaved(
		file: TaskFile,
		version: { readonly mtimeSize: string; hash(): Promise<string> },
	): Promise<{ artifactId?: string } | undefined>
	/**
	 * Runs the upload, then remembers that the cloud has this version. `rowSaved` is called when the
	 * artifact names the content before file storage has its bytes.
	 */
	save(
		file: TaskFile,
		version: FileVersion,
		upload: (rowSaved: (artifactId: string) => Promise<void>) => Promise<SavedUpload>,
	): Promise<SavedUpload>
	/** A text file's frontmatter. The default reads simple YAML only. */
	frontmatter?(content: string): Record<string, unknown>
	/** What to do about a failed call. The default stops every upload on a 402, a 403 or a 404. */
	classify?(error: unknown): RpcErrorAction
	/** The reason to report for an error. */
	describe?(error: unknown): string
	/** An error ended every upload for this task. */
	onStop?(reason: string): void
}

interface Upload extends QueueItem {
	readonly file: TaskFile
	readonly operation: UploadOperation | undefined
	/** The `mtime:size` the last try read. */
	mtimeSize?: string
	settle(result: UploadResult): void
}

export class ArtifactUploader {
	private readonly host: UploaderHost
	/** One queue, or one per file name for a host that uploads in parallel. */
	private readonly queues = new Map<string, Outbox<Upload>>()
	private readonly waiting = new Set<Upload>()
	private readonly refused = new Map<string, { mtimeSize: string; reason: string }>()
	private stopReason: string | undefined
	private sent = 0

	constructor(host: UploaderHost) {
		this.host = host
	}

	/** Nothing more will be sent: the host closed it, or an error ended every upload. */
	get isStopped(): boolean {
		return this.stopReason !== undefined
	}

	/**
	 * Sends the file as it is when its turn comes. With an operation it is sent even if the cloud has
	 * the content, because the API logs the operation and checks a design's open questions. Never rejects.
	 */
	send(file: TaskFile, operation?: UploadOperation): Promise<UploadResult> {
		return new Promise((resolve) => {
			if (this.stopReason !== undefined) {
				resolve({ status: 'failed', reason: this.stopReason })
				return
			}
			const upload: Upload = {
				id: String(++this.sent),
				plane: 'daemon',
				sizeBytes: file.name.length,
				keep: true,
				file,
				operation,
				settle: (result) => {
					if (this.waiting.delete(upload)) resolve(result)
				},
			}
			this.waiting.add(upload)
			this.queueFor(file.name).push(upload)
		})
	}

	/** Whether this version of the file was refused, so sending it again is pointless. */
	isRefused(name: string, mtimeSize: string): boolean {
		return this.refused.get(name)?.mtimeSize === mtimeSize
	}

	/** Resolves when nothing is left to send, or after `ms`. */
	async drain(ms: number): Promise<void> {
		await Promise.all([...this.queues.values()].map((queue) => queue.drain(ms)))
	}

	close(): void {
		this.stop('the session ended')
	}

	private queueFor(name: string): Outbox<Upload> {
		const key = this.host.inParallel ? name : ''
		const existing = this.queues.get(key)
		if (existing) return existing
		const queue = new Outbox<Upload>({
			send: async (upload) => {
				upload.settle(await this.tryOnce(upload))
				this.closeIfDone(key, queue)
			},
			classify: (error) => {
				const action = this.classify(error)
				return isRetry(action) ? { kind: 'retry-limited', maxAttempts: TRIES - 1 } : action
			},
			onSkip: (upload, error) => {
				upload.settle(this.giveUp(upload, error))
				this.closeIfDone(key, queue)
			},
			onStopBinding: (reason) => {
				this.stop(reason)
				this.host.onStop?.(reason)
			},
			onStopAll: (reason) => this.stop(reason),
			log: this.host.log,
			...this.host.backoff,
		})
		this.queues.set(key, queue)
		return queue
	}

	/** Open queues are known to the whole process, so one per file can't stay open. */
	private closeIfDone(key: string, queue: Outbox<Upload>): void {
		if (!this.host.inParallel || queue.length > 1) return // the upload that just ended is still in it
		this.queues.delete(key)
		queue.close()
	}

	private stop(reason: string): void {
		this.stopReason ??= reason
		for (const queue of this.queues.values()) queue.close()
		this.queues.clear()
		for (const upload of this.waiting) upload.settle({ status: 'failed', reason })
	}

	private classify(error: unknown): RpcErrorAction {
		return this.host.classify?.(error) ?? classifyRpcError(error, 'daemon')
	}

	private giveUp(upload: Upload, error: unknown): UploadResult {
		const reason = this.host.describe?.(error) ?? errorMessage(error)
		if (!isRetry(this.classify(error))) return this.refuse(upload, reason)
		this.host.log(`task file ${upload.file.name} not synced: ${reason}`)
		return { status: 'failed', reason }
	}

	private refuse({ file, mtimeSize }: Upload, reason: string): UploadResult {
		this.host.log(`task file ${file.name} not synced: ${reason}`)
		if (mtimeSize !== undefined) this.refused.set(file.name, { mtimeSize, reason })
		return { status: 'refused', reason }
	}

	/** Reads the file again on every try, so a retry sends the latest version. */
	private async tryOnce(upload: Upload): Promise<UploadResult> {
		const { file, operation } = upload
		const before = await statFile(file.path)
		if (!before) return { status: 'missing' }
		const { mtimeSize, size, isLink } = before
		upload.mtimeSize = mtimeSize

		const refused = this.refused.get(file.name)
		if (refused?.mtimeSize === mtimeSize) return { status: 'refused', reason: refused.reason }

		// Before anything reads the file: a read of a file this large throws, and a link can lead anywhere.
		const isText = isTextFile(file.name)
		if (isLink) return this.refuse(upload, LINK)
		if (isText && size > MAX_ARTIFACT_TEXT_BYTES)
			return this.refuse(upload, 'over 10 MiB, the limit for text files')
		if (!isText && size === 0) return this.refuse(upload, 'the file is empty')
		if (!isText && size > MAX_UPLOAD_BYTES) return this.refuse(upload, 'over 2 GiB, the most a host can upload')

		// Every read goes through this handle: a link or another file put at the path since is never read.
		const handle = await openChecked(file.path, before)
		if (handle === 'link') return this.refuse(upload, LINK)
		if (!handle) return { status: 'missing' }
		try {
			const isStale = async () => ((await statFile(file.path))?.mtimeSize ?? mtimeSize) !== mtimeSize
			let content: string | undefined
			const readText = async () => (content ??= (await readAll(handle)).toString('utf8'))
			let hash: Promise<string> | undefined
			const readHash = () => (hash ??= isText ? readText().then(ohash) : sha256Of(handle))

			if (!operation) {
				const saved = await this.host.findSaved(file, { mtimeSize, hash: readHash })
				if (saved) return { status: 'unchanged', artifactId: saved.artifactId, isStale: await isStale() }
			}

			const version = { hash: await readHash(), mtimeSize }
			const { isStaleCopy, ...result } = await this.host.save(file, version, async (rowSaved) =>
				isText
					? this.upsert(file, await readText(), operation ?? this.host.operationFor(file))
					: this.uploadBytes(file, handle, version.hash, size, rowSaved),
			)
			if (isStaleCopy)
				return { status: 'refused', reason: 'it is an old copy of a file that moved to another path' }
			return { status: 'saved', ...result, isStale: await isStale() }
		} finally {
			await handle.close()
		}
	}

	private async upsert(file: TaskFile, content: string, operation: UploadOperation): Promise<SavedUpload> {
		const { content: _fileContent, ...operationContents } = operation.contents
		const { artifactId, designQuestionsResolved, isStaleCopy } = await this.host.upsert({
			taskId: this.host.taskId,
			sessionId: this.host.sessionId,
			fileName: file.name,
			content,
			operationType: operation.type,
			operationContents,
			frontmatter: this.host.frontmatter?.(content) ?? frontmatter(content),
		})
		return { artifactId, designQuestionsResolved, isStaleCopy }
	}

	private async uploadBytes(
		file: TaskFile,
		handle: FileHandle,
		contentHash: string,
		fileSizeBytes: number,
		rowSaved: (artifactId: string) => Promise<void>,
	): Promise<SavedUpload> {
		const contentType = getMimeType(file.name)
		const body = { taskId: this.host.taskId, fileName: file.name, contentType, contentHash, fileSizeBytes }
		const calls = this.host.saveAfterUpload?.()
		const signed = await calls?.requestUpload(body).catch(rethrowUnlessRouteIsMissing)
		if (calls && signed) {
			await this.putBytes(handle, body, signed.uploadUrl, signed.headers)
			const saved = await calls.saveUpload(body).catch(rethrowUnlessRouteIsMissing)
			if (saved) return { artifactId: saved.artifactId, isStaleCopy: saved.isStaleCopy }
		}

		const { artifactId, uploadUrl, isStaleCopy } = await this.host.createUpload(body)
		if (isStaleCopy) return { artifactId, isStaleCopy }
		await rowSaved(artifactId)
		await this.putBytes(handle, body, uploadUrl)
		return { artifactId }
	}

	/** Reads the bytes only now that the server accepts their size, so a huge file never fills the memory. */
	private async putBytes(
		handle: FileHandle,
		{ contentHash, contentType }: UploadRequest,
		uploadUrl: string,
		headers?: Record<string, string>,
	): Promise<void> {
		const bytes = await readAll(handle)
		if (sha256Hex(bytes) !== contentHash) throw new Error('the file changed while it was being sent')
		const response = await fetch(uploadUrl, {
			method: 'PUT',
			headers: new Headers({ 'content-type': contentType, ...headers }), // the URL is signed for these
			body: bytes,
			signal: timeout(30_000 + Math.ceil(bytes.length / 100), this.host.signal), // 100 KB/s at worst
		})
		// Not an RpcError, so the queue tries again with a new URL, as after a network failure.
		if (!response.ok) throw await FileStorageError.from('upload', response)
		await response.arrayBuffer().catch(() => undefined)
	}
}

/** During a deploy, a server from before a route can answer. A task that is gone is a 404 from every route. */
function rethrowUnlessRouteIsMissing(error: unknown): undefined {
	if ((error as { status?: unknown } | null)?.status !== 404) throw error
}

/**
 * Which file this is, and whether something wrote to it: its mtime, size, inode and ctime. A program can
 * set the mtime back, as `cp -p` does, but not the ctime. Hosts store it under the name `mtimeSize`.
 */
export const fileVersion = (stats: Stats): string => `${stats.mtimeMs}:${stats.size}:${stats.ino}:${stats.ctimeMs}`

interface FileStat {
	readonly mtimeSize: string
	readonly size: number
	readonly isLink: boolean
	readonly dev: number
	readonly ino: number
}

/** A file or a link at the path. A link is not followed: its own version is what a scan sees. */
async function statFile(path: string): Promise<FileStat | undefined> {
	const stats = await lstat(path).catch(() => undefined)
	if (!stats?.isFile() && !stats?.isSymbolicLink()) return undefined
	const { size, dev, ino } = stats
	return { mtimeSize: fileVersion(stats), size, isLink: stats.isSymbolicLink(), dev, ino }
}

/** Where the system has it (not Windows), opening a link fails instead of following it. */
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0

/**
 * The file that statFile saw, opened. 'link' when a link is at the path now, undefined when nothing is.
 * Rejects when another file is there, so the next try looks at that one.
 */
async function openChecked(path: string, seen: FileStat): Promise<FileHandle | 'link' | undefined> {
	const handle = await open(path, constants.O_RDONLY | NO_FOLLOW).catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'ELOOP') return 'link' as const
		if (error.code === 'ENOENT') return undefined
		throw error
	})
	if (typeof handle !== 'object') return handle
	const stats = await handle.stat().catch(async (error: unknown) => {
		await handle.close()
		throw error
	})
	if (stats.dev === seen.dev && stats.ino === seen.ino) return handle
	await handle.close()
	throw new Error('the file changed while it was being opened')
}

/** Reads the file from its start in chunks, by position, so one handle serves several reads. */
async function* chunksOf(handle: FileHandle): AsyncGenerator<Buffer> {
	const buffer = Buffer.alloc(1024 * 1024)
	for (let position = 0; ; ) {
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
		if (bytesRead === 0) return
		position += bytesRead
		yield buffer.subarray(0, bytesRead) // the next chunk overwrites it
	}
}

async function readAll(handle: FileHandle): Promise<Buffer> {
	const chunks: Buffer[] = []
	for await (const chunk of chunksOf(handle)) chunks.push(Buffer.from(chunk))
	return Buffer.concat(chunks)
}

/** The hex SHA-256 of the file's bytes, as sha256File gives it, without reading the whole file into memory. */
async function sha256Of(handle: FileHandle): Promise<string> {
	const hash = createHash('sha256')
	for await (const chunk of chunksOf(handle)) hash.update(chunk)
	return hash.digest('hex')
}
