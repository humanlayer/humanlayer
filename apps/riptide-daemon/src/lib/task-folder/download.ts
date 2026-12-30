// Fetches an artifact's bytes from file storage into a file outside the task folder. Only complete
// files with the right content come back, so a bad download never touches the file an agent sees.

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'

import { FileStorageError } from '@humanlayer/session-sdk-artifacts'

import { shouldRetryORPCRequest } from '@/orpc/retry-policy'

export interface DownloadTiming {
	/** The wait after the first failed try. It doubles each time. */
	readonly firstWaitMs: number
	/** A transfer that sends nothing for this long has failed. */
	readonly stallMs: number
}

/** Waits for about 30 seconds over five tries. A row can arrive that much earlier than its bytes. */
const DEFAULT_TIMING: DownloadTiming = { firstWaitMs: 2_000, stallMs: 30_000 }

export interface DownloadRequest {
	/** Signed URLs expire, so each try asks for its own. */
	readonly getUrl: () => Promise<string>
	/** The SHA-256 the bytes must have, or undefined when the artifact doesn't say. */
	readonly sha256: string | undefined
	/** Where the file is written. */
	readonly folder: string
	readonly tries: number
	/** False once a newer version arrived, which ends the download. */
	readonly isStillWanted: () => boolean
	readonly onFailedTry: (error: unknown, attempt: number) => void
	readonly timing?: DownloadTiming
}

/** The caller moves or removes the file. */
export interface DownloadedFile {
	readonly path: string
	readonly sha256: string
}

/** Every try failed. The message is fixed, so error reports group, and `cause` says what happened last. */
export class ArtifactDownloadError extends Error {
	constructor(cause: unknown) {
		super('Could not download an artifact from file storage', { cause })
		this.name = 'ArtifactDownloadError'
	}
}

/** Returns undefined when the download is no longer wanted. Rejects with ArtifactDownloadError after the last try. */
export async function downloadFile(request: DownloadRequest): Promise<DownloadedFile | undefined> {
	const { getUrl, folder, tries, isStillWanted, onFailedTry, timing = DEFAULT_TIMING } = request
	await mkdir(folder, { recursive: true })
	const path = join(folder, crypto.randomUUID())
	for (let attempt = 1; isStillWanted(); attempt++) {
		let url: string | undefined
		try {
			const sha256 = await inTurn(async () => {
				url = await getUrl()
				return transfer(url, path, timing.stallMs)
			})
			if (request.sha256 === undefined || request.sha256 === sha256) return { path, sha256 }
			throw new Error(`File storage has other bytes than the artifact names: ${sha256}`)
		} catch (error) {
			await rm(path, { force: true })
			onFailedTry(error, attempt)
			// File storage can always have the bytes later, but the API's refusal of a URL is final.
			const isFinal = url === undefined && !shouldRetryORPCRequest(error)
			if (isFinal || attempt >= tries) throw new ArtifactDownloadError(error)
			await sleep(timing.firstWaitMs * 2 ** (attempt - 1), undefined, { ref: false })
		}
	}
	return undefined
}

/** Streams the bytes to `path` and returns their hash. */
async function transfer(url: string, path: string, stallMs: number): Promise<string> {
	const stall = new AbortController()
	const timer = setTimeout(() => stall.abort(new Error('File storage stopped sending')), stallMs)
	try {
		const response = await fetch(url, { signal: stall.signal })
		if (!response.ok) throw await FileStorageError.from('download', response)
		const hash = createHash('sha256')
		await pipeline(
			response.body ?? [],
			async function* (chunks: AsyncIterable<Uint8Array>) {
				for await (const chunk of chunks) {
					timer.refresh()
					hash.update(chunk)
					yield chunk
				}
			},
			createWriteStream(path),
		)
		return hash.digest('hex')
	} finally {
		clearTimeout(timer)
	}
}

const MAX_TRANSFERS = 8
let transfers = 0
const waiting: Array<() => void> = []

/** A task can have hundreds of files, so only a few transfer at once. */
async function inTurn<Result>(task: () => Promise<Result>): Promise<Result> {
	if (transfers < MAX_TRANSFERS) transfers++
	else await new Promise<void>((resolve) => waiting.push(resolve))
	try {
		return await task()
	} finally {
		const next = waiting.shift()
		if (next) next()
		else transfers--
	}
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000

/** Removes what a crash left behind. Downloads of other tasks use the folder too, so recent files stay. */
export async function removeAbandonedDownloads(folder: string): Promise<void> {
	const names = await readdir(folder).catch(() => [])
	for (const name of names) {
		const path = join(folder, name)
		const stats = await stat(path).catch(() => undefined)
		if (stats && Date.now() - stats.mtimeMs > ONE_DAY_MS) await rm(path, { force: true })
	}
}
