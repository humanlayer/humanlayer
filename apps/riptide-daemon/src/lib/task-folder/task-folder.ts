// A task's folder on this host: the only code that changes the files in it on the cloud's behalf. It
// never destroys bytes the cloud doesn't have. decide.ts holds the rules, and the folder's record
// holds what they need to know: what this host and the cloud last agreed on for each path.

import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { isTextFile, MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactData } from '@/collections/types'
import logger from '@/logger'

import { decideDelete, decideRow, type PathFacts } from './decide'
import { ArtifactDownloadError, type DownloadTiming, downloadFile, removeAbandonedDownloads } from './download'
import { type FileOnDisk, hashFormatOf, hashText, moveToTrash, openFile, removeTrashCopies, replaceFile } from './files'
import { FolderRecord, type FolderRecordEntry } from './folder-record'

export interface TaskFolderPaths {
	/** The task's files: ~/.humanlayer/riptide/artifacts/<taskId>/ */
	readonly storagePath: string
	/** ~/.humanlayer/riptide/artifact-records/<taskId>.json */
	readonly recordPath: string
}

/** The artifact that holds a file's content, so the file has nothing to upload. */
export interface SavedFile {
	readonly artifactId: string
	/** Can be older than the artifact's row, when this host hasn't written the newest one yet. */
	readonly hash: string
}

/** A file that keeps changing is one a program is writing to. After this many tries, the next row or restart tries again. */
const MAX_ATTEMPTS = 5

/** Tries for a row that just arrived. Later tries come one at a time, with each scan and session. */
const DOWNLOAD_TRIES = 5

/** The content of a row. */
interface Content {
	/** The bytes, or the path of a downloaded file that holds them. */
	readonly data: Uint8Array | string
	/** In the format of the row's hash. */
	readonly hash: string
}

/** A file the cloud has and this host doesn't, or only in an older version. */
interface MissingFile {
	readonly row: ArtifactData
	isDownloading: boolean
}

const isStoredInS3 = (row: ArtifactData) => row.storage_type === 's3'

/** A text row carries its content, so its hash can't disagree with it. */
const contentHashOf = (row: ArtifactData) => (isStoredInS3(row) ? row.content_hash : hashText(row.content))

export class TaskFolder {
	private readonly record: Promise<FolderRecord>
	/** The last thing queued for each path, which the next one waits for. */
	private readonly queues = new Map<string, Promise<unknown>>()
	/** Hashes this host saved for a path, oldest first. Rows for all but the last are echoes of saves that were replaced. */
	private readonly saves = new Map<string, string[]>()
	/** By path. Whatever reaches a path next takes its entry out, which also ends the download. */
	private readonly missingFiles = new Map<string, MissingFile>()
	/** Rows that are still being applied. */
	private readonly arriving = new Set<Promise<void>>()
	private lastScan: Promise<unknown> = Promise.resolve()

	constructor(
		private readonly paths: TaskFolderPaths,
		/** Asks the API for a new signed URL. */
		private readonly getDownloadUrl: (row: ArtifactData) => Promise<string>,
		private readonly downloadTiming?: DownloadTiming,
	) {
		this.record = FolderRecord.load(paths.recordPath)
		removeAbandonedDownloads(this.temporaryFolder).catch((error: unknown) => {
			logger.warn({ err: error }, 'Task folder: could not remove old downloads')
		})
	}

	/**
	 * Brings the file up to date with its row, unless the file holds something newer. Rejects when the
	 * content can't be downloaded: the old file stays, and the path counts as missing.
	 */
	applyRow(row: ArtifactData): Promise<void> {
		return this.trackArrival(this.receive(row))
	}

	/** `missing()` waits for these, so it doesn't list a file that is about to arrive. */
	private trackArrival(arrival: Promise<void>): Promise<void> {
		this.arriving.add(arrival)
		const forget = () => this.arriving.delete(arrival)
		arrival.then(forget, forget)
		return arrival
	}

	private async receive(row: ArtifactData): Promise<void> {
		const path = row.file_name
		this.missingFiles.delete(path)
		const content = isStoredInS3(row) ? undefined : { data: Buffer.from(row.content), hash: contentHashOf(row) }
		const outcome = await this.oneAtATime(path, async () => {
			const result = await this.bringUpToDate(row, content)
			if (result === 'needs-content') this.missingFiles.set(path, { row, isDownloading: false })
			return result
		})
		const missing = this.missingFiles.get(path)
		if (outcome === 'needs-content' && missing?.row === row) await this.download(missing, DOWNLOAD_TRIES)
	}

	/**
	 * Files in the cloud that are not on this host in their newest version. Waits up to `waitMs` for
	 * rows that are still arriving.
	 */
	async missing(waitMs: number): Promise<string[]> {
		const arrived = Promise.allSettled([...this.arriving])
		await Promise.race([arrived, sleep(waitMs, undefined, { ref: false })])
		return [...this.missingFiles.keys()].sort()
	}

	/** Tries once more to download each missing file, in the background. */
	retryMissing(): void {
		for (const file of this.missingFiles.values()) {
			if (file.isDownloading) continue
			this.trackArrival(this.download(file, 1)).catch((error: unknown) => {
				if (error instanceof ArtifactDownloadError) return // logged with each try
				logger.error({ err: error, path: file.row.file_name }, 'Task folder: could not write a download')
			})
		}
	}

	/** Runs scans of this folder one after another, so two sessions never send the same file at once. */
	scan<Result>(run: () => Promise<Result>): Promise<Result> {
		this.retryMissing()
		const scan = this.lastScan.then(run, run)
		this.lastScan = scan
		return scan
	}

	/** Moves the file of a deleted artifact to the trash, unless it holds an edit the cloud doesn't have. */
	async applyDelete(row: ArtifactData): Promise<void> {
		const path = row.file_name
		this.missingFiles.delete(path)
		await this.oneAtATime(path, async () => {
			const record = await this.record
			const facts = await this.factsAbout(row, await openFile(this.pathOf(path)), record.get(path))
			const decision = decideDelete({ ...facts, hasRecords: record.existed })
			logger.debug({ path, decision }, 'Task folder: artifact deleted')
			if (decision === 'leave') return
			if (decision === 'trash') await moveToTrash(this.paths.storagePath, path)
			record.delete(path)
			this.saves.delete(path)
		})
	}

	/**
	 * Uploads a file's content and remembers that the cloud has it. Rows for the same path wait, so
	 * an echo can't arrive before its save is recorded. If the upload fails, nothing here changes.
	 */
	async save<Result extends { artifactId: string }>(
		path: string,
		hash: string,
		/** Calls `rowSaved` if the artifact row names this content before its bytes are in S3. */
		upload: (rowSaved: (artifactId: string) => Promise<void>) => Promise<Result>,
	): Promise<Result> {
		return this.oneAtATime(path, async () => {
			const record = await this.record
			const before = record.get(path)
			const saves = this.saves.get(path) ?? []
			if (saves.at(-1) !== hash) this.saves.set(path, [...saves, hash])

			const result = await upload(async (artifactId) => {
				record.set(path, { artifactId, hash, mtimeSize: '', bytesMissing: true })
				await record.flush()
			})
			this.missingFiles.delete(path)
			await this.recordSave(record, path, { artifactId: result.artifactId, hash }, before)
			return result
		})
	}

	/**
	 * The artifact that already has this file's content, or undefined when there is something to
	 * upload. `file` is usually the one in this folder, but can be one under the older `rpi/` path.
	 */
	async findSaved(
		path: string,
		file: string,
		findRow: () => ArtifactData | undefined,
	): Promise<SavedFile | undefined> {
		return this.oneAtATime(path, async () => {
			const disk = await openFile(file)
			if (!disk) return undefined
			const record = await this.record
			const entry = record.get(path)
			if (entry && !entry.bytesMissing) {
				if (entry.mtimeSize === disk.mtimeSize) return entry
				if (await this.holds(disk, entry)) {
					if (this.shouldBecomeText(path, disk, entry.hash, findRow())) return undefined
					record.set(path, { ...entry, mtimeSize: this.mtimeSizeToRecord(path, entry.hash, disk.mtimeSize) })
					return entry
				}
			}
			const row = findRow()
			if (!row || row.is_deleted || (entry?.bytesMissing && entry.hash === row.content_hash)) return undefined
			if ((await disk.hash(hashFormatOf(row.content_hash))) !== row.content_hash) return undefined
			if (this.shouldBecomeText(path, disk, row.content_hash, row)) return undefined
			const saved = { artifactId: row.id, hash: row.content_hash }
			record.set(path, {
				...saved,
				mtimeSize: this.mtimeSizeToRecord(path, saved.hash, disk.mtimeSize),
			})
			return saved
		})
	}

	/** Resolves once the record is on disk. Doesn't wait for downloads or uploads. */
	async flush(): Promise<void> {
		await (await this.record).flush()
	}

	/** Downloads don't hold the path, so an agent's save never waits for one. */
	private async download(file: MissingFile, tries: number): Promise<void> {
		const { row } = file
		const path = row.file_name
		const isStillMissing = () => this.missingFiles.get(path) === file
		const format = hashFormatOf(row.content_hash)
		file.isDownloading = true
		let downloaded: string | undefined
		try {
			const result = await downloadFile({
				getUrl: () => this.getDownloadUrl(row),
				sha256: format === 'bytes' ? row.content_hash : undefined,
				folder: this.temporaryFolder,
				tries,
				isStillWanted: isStillMissing,
				onFailedTry: (error, attempt) =>
					logger.warn({ err: error, path, artifactId: row.id, attempt }, 'Task folder: download failed'),
				timing: this.downloadTiming,
			})
			if (!result) return
			downloaded = result.path
			const hash =
				format === 'bytes' ? result.sha256 : ((await (await openFile(result.path))?.hash(format)) ?? '')
			await this.oneAtATime(path, async () => {
				if (!isStillMissing()) return
				await this.bringUpToDate(row, { data: result.path, hash })
				this.missingFiles.delete(path)
			})
		} finally {
			file.isDownloading = false
			if (downloaded) await rm(downloaded, { force: true })
		}
	}

	private async bringUpToDate(row: ArtifactData, content: Content | undefined): Promise<'done' | 'needs-content'> {
		const path = row.file_name
		const record = await this.record
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			const disk = await openFile(this.pathOf(path))
			const entry = record.get(path)
			const facts = await this.factsAbout(row, disk, entry)
			const decision = decideRow(facts)
			if (decision === 'leave') {
				logger.debug({ path }, 'Task folder: kept a file that is newer than its row')
				return 'done'
			}
			if (decision === 'record') {
				// The row's bytes never reached S3, so this file is still the only copy.
				if (entry?.bytesMissing && entry.hash === facts.row) return 'done'
				await this.recordContent(record, row, facts.row, disk?.mtimeSize ?? '')
				return 'done'
			}
			if (content === undefined) return 'needs-content'

			if (decision === 'trash-then-write') {
				const trashed = await moveToTrash(this.paths.storagePath, path)
				logger.warn({ path, trashed }, 'Task folder: both sides changed; kept the local file in the trash')
			}
			const written = await replaceFile({
				path: this.pathOf(path),
				content: content.data,
				expected: decision === 'write' ? disk : undefined,
				temporaryFolder: this.temporaryFolder,
			})
			if (written === undefined) continue // the file changed in the meantime, so decide again
			await this.recordContent(record, row, content.hash, written)
			this.saves.delete(path) // the disk follows the cloud again, so rows in order need no protection
			logger.info({ path }, 'Task folder: wrote artifact to disk')
			return 'done'
		}
		throw new Error(`${path} kept changing while its newer version was written`)
	}

	private async factsAbout(
		row: ArtifactData,
		disk: FileOnDisk | undefined,
		entry: FolderRecordEntry | undefined,
	): Promise<PathFacts> {
		const rowHash = contentHashOf(row)
		const format = hashFormatOf(rowHash)
		const isRecorded = disk !== undefined && entry !== undefined && (await this.holds(disk, entry))
		const diskHash = isRecorded && hashFormatOf(entry.hash) === format ? entry.hash : await disk?.hash(format)
		let record = entry?.hash
		// Use the disk's hash, because the record's can be in the other format. Content whose bytes
		// never reached S3 was never agreed on.
		if (isRecorded) record = entry.bytesMissing ? undefined : diskHash
		return { disk: diskHash, row: rowHash, record, isEarlierSave: this.isEarlierSave(row.file_name, rowHash) }
	}

	private async holds(disk: FileOnDisk, entry: FolderRecordEntry): Promise<boolean> {
		return disk.mtimeSize === entry.mtimeSize || (await disk.hash(hashFormatOf(entry.hash))) === entry.hash
	}

	/** Rows arrive in the order they were saved, so seeing one means its predecessors won't come. */
	private isEarlierSave(path: string, hash: string): boolean {
		const saves = this.saves.get(path)
		const position = saves?.indexOf(hash) ?? -1
		if (saves === undefined || position < 0) return false
		this.saves.set(path, saves.slice(position))
		return saves.at(-1) !== hash
	}

	private async recordSave(
		record: FolderRecord,
		path: string,
		saved: SavedFile,
		before: FolderRecordEntry | undefined,
	): Promise<void> {
		const disk = await openFile(this.pathOf(path))
		if (!disk) return // saved from elsewhere, or removed since. Its row brings the file.
		const isOnDisk = (await disk.hash(hashFormatOf(saved.hash))) === saved.hash
		if (isOnDisk) {
			record.set(path, { ...saved, mtimeSize: disk.mtimeSize })
		} else if (before && (await this.holds(disk, before))) {
			// A row replaced the file while this save waited. The disk holds that version and no edit,
			// so the record keeps saying so, and this save's own row replaces it.
			record.set(path, before)
		} else {
			record.set(path, { ...saved, mtimeSize: '' }) // edited again since
		}
	}

	private async recordContent(
		record: FolderRecord,
		row: ArtifactData,
		hash: string,
		mtimeSize: string,
	): Promise<void> {
		const path = row.file_name
		record.set(path, { artifactId: row.id, hash, mtimeSize: this.mtimeSizeToRecord(path, hash, mtimeSize) })
		await removeTrashCopies(this.paths.storagePath, path, hash)
	}

	/**
	 * The web app uploads .json files as S3 objects, and an agent's host turns them into text, which
	 * the app can show. Without a mtimeSize, findSaved looks at the row each time and notices.
	 */
	private mtimeSizeToRecord(path: string, hash: string, mtimeSize: string): string {
		return isTextFile(path) && hashFormatOf(hash) === 'bytes' ? '' : mtimeSize
	}

	private shouldBecomeText(path: string, disk: FileOnDisk, hash: string, row: ArtifactData | undefined): boolean {
		const canBeText = isTextFile(path) && disk.size <= MAX_ARTIFACT_TEXT_BYTES
		return canBeText && row !== undefined && isStoredInS3(row) && row.content_hash === hash
	}

	private oneAtATime<Result>(path: string, change: () => Promise<Result>): Promise<Result> {
		const previous = this.queues.get(path) ?? Promise.resolve()
		const next = previous.then(change, change)
		this.queues.set(path, next)
		const forget = () => {
			if (this.queues.get(path) === next) this.queues.delete(path)
		}
		next.then(forget, forget)
		return next
	}

	/** On the same volume as the task's folder, and outside it. */
	private get temporaryFolder(): string {
		return join(dirname(this.paths.storagePath), '.incoming')
	}

	private pathOf(path: string): string {
		return join(this.paths.storagePath, ...path.split('/'))
	}
}
