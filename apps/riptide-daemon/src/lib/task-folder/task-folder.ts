// A task's folder on this host: the only code that changes the files in it on the cloud's behalf. It
// never destroys bytes the cloud doesn't have. decide.ts holds the rules, and the folder's record
// holds what they need to know: what this host and the cloud last agreed on for each path.

import { dirname, join } from 'node:path'

import { isTextFile } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactData } from '@/collections/types'
import logger from '@/logger'

import { decideDelete, decideRow, type PathFacts } from './decide'
import {
	type FileOnDisk,
	hashBytes,
	hashFormatOf,
	hashText,
	moveToTrash,
	openFile,
	removeTrashCopies,
	replaceFile,
} from './files'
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

const isStoredInS3 = (row: ArtifactData) => row.storage_type === 's3'

/** A text row carries its content, so its hash can't disagree with it. */
const contentHashOf = (row: ArtifactData) => (isStoredInS3(row) ? row.content_hash : hashText(row.content))

export class TaskFolder {
	private readonly record: Promise<FolderRecord>
	/** The last thing queued for each path, which the next one waits for. */
	private readonly queues = new Map<string, Promise<unknown>>()
	/** Hashes this host saved for a path, oldest first. Rows for all but the last are echoes of saves that were replaced. */
	private readonly saves = new Map<string, string[]>()
	/** Counts what reached each path. A download that started before the latest is out of date. */
	private readonly arrivals = new Map<string, number>()

	constructor(
		private readonly paths: TaskFolderPaths,
		private readonly download: (row: ArtifactData) => Promise<Uint8Array>,
	) {
		this.record = FolderRecord.load(paths.recordPath)
	}

	/** Brings the file up to date with its row, unless the file holds something newer. */
	async applyRow(row: ArtifactData): Promise<void> {
		const path = row.file_name
		const arrival = this.countArrival(path)
		const content = isStoredInS3(row) ? undefined : Buffer.from(row.content)
		const outcome = await this.oneAtATime(path, () => this.bringUpToDate(row, content))
		if (outcome !== 'needs-content') return

		// Downloads don't hold the path, so an agent's save never waits for one.
		const downloaded = await this.download(row)
		await this.oneAtATime(path, async () => {
			if (this.arrivals.get(path) === arrival) await this.bringUpToDate(row, downloaded)
		})
	}

	/** Moves the file of a deleted artifact to the trash, unless it holds an edit the cloud doesn't have. */
	async applyDelete(row: ArtifactData): Promise<void> {
		const path = row.file_name
		this.countArrival(path)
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
			this.countArrival(path)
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
					if (this.shouldBecomeText(path, entry.hash, findRow())) return undefined
					record.set(path, { ...entry, mtimeSize: this.mtimeSizeToRecord(path, entry.hash, disk.mtimeSize) })
					return entry
				}
			}
			const row = findRow()
			if (!row || row.is_deleted || (entry?.bytesMissing && entry.hash === row.content_hash)) return undefined
			if ((await disk.hash(hashFormatOf(row.content_hash))) !== row.content_hash) return undefined
			if (this.shouldBecomeText(path, row.content_hash, row)) return undefined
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

	private async bringUpToDate(row: ArtifactData, content: Uint8Array | undefined): Promise<'done' | 'needs-content'> {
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
				bytes: content,
				expected: decision === 'write' ? disk : undefined,
				temporaryFolder: join(dirname(this.paths.storagePath), '.incoming'),
			})
			if (written === undefined) continue // the file changed in the meantime, so decide again
			// Record what is really on disk. If S3 returned other bytes than the row names, the next replay fixes it.
			await this.recordContent(record, row, hashBytes(content, hashFormatOf(facts.row)), written)
			this.saves.delete(path) // the disk follows the cloud again, so rows in order need no protection
			logger.info({ path, bytes: content.byteLength }, 'Task folder: wrote artifact to disk')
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

	private shouldBecomeText(path: string, hash: string, row: ArtifactData | undefined): boolean {
		return isTextFile(path) && row !== undefined && isStoredInS3(row) && row.content_hash === hash
	}

	private countArrival(path: string): number {
		const arrival = (this.arrivals.get(path) ?? 0) + 1
		this.arrivals.set(path, arrival)
		return arrival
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

	private pathOf(path: string): string {
		return join(this.paths.storagePath, ...path.split('/'))
	}
}
