import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import z from 'zod/v4'

import { Sentry } from '@/instrument'
import logger from '@/logger'

const recordEntrySchema = z.object({
	artifactId: z.string(),
	/** The content this host and the cloud last agreed on, in the format of the row's content_hash. */
	hash: z.string(),
	/** The `version` of the file that held it. Skips hashing when nothing changed. Empty when unknown. */
	version: z.string(),
	/** The row names this content, but its bytes never reached S3. So the local file is the only copy. */
	bytesMissing: z.literal(true).optional(),
	/**
	 * This host asked the cloud to move the artifact to one of these paths, or to delete it, and got no
	 * answer. So its next row can say that this happened, even if the agent has undone it by then.
	 * Empty when it asked only for a delete. It ends once the cloud shows what happened.
	 */
	unconfirmed: z.array(z.string()).optional(),
	/** When this host last asked, in milliseconds since 1970. A mark counts only for a while after that. */
	unconfirmedAt: z.number().optional(),
})

const folderRecordSchema = z.record(z.string(), recordEntrySchema)

export type FolderRecordEntry = z.infer<typeof recordEntrySchema>

/**
 * What this host and the cloud last agreed on for each path of a task folder. It survives restarts,
 * and its file sits outside the task folder, so it never syncs.
 */
export class FolderRecord {
	private changed = false
	private saving: Promise<void> | undefined

	private constructor(
		private readonly file: string,
		private readonly entries: Map<string, FolderRecordEntry>,
		/** False on the first run for this task, or when the file couldn't be read. */
		readonly existed: boolean,
	) {}

	/** Never rejects. An unreadable record counts as none, which is safe: files that differ go to the trash. */
	static async load(file: string): Promise<FolderRecord> {
		try {
			const entries = folderRecordSchema.parse(JSON.parse(await readFile(file, 'utf8')))
			return new FolderRecord(file, new Map(Object.entries(entries)), true)
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				logger.error({ err: error, file }, 'Could not read the artifact record; starting a new one')
				Sentry.captureException(error, { tags: { error_type: 'artifact_record_load' } })
			}
			return new FolderRecord(file, new Map(), false)
		}
	}

	get(path: string): FolderRecordEntry | undefined {
		return this.entries.get(path)
	}

	/** Where this host has an artifact's file. An out-of-date copy of a moved file makes that more than one place. */
	pathsOf(artifactId: string): string[] {
		const paths: string[] = []
		for (const [path, entry] of this.entries) if (entry.artifactId === artifactId) paths.push(path)
		return paths
	}

	/** Every path, as it is now. */
	entriesNow(): ReadonlyMap<string, FolderRecordEntry> {
		return new Map(this.entries)
	}

	/**
	 * Keeps `unconfirmed`, because a later save says nothing about a move that had no answer. A delete
	 * is different: the server skips one whose artifact has other content, and every hash recorded here
	 * is content the cloud has. So once the content changes, a delete without an answer can't happen.
	 */
	set(path: string, entry: FolderRecordEntry): void {
		const before = this.entries.get(path)
		const isDeleteOnly = before?.unconfirmed?.length === 0
		const isAnswered = isDeleteOnly && before.hash !== entry.hash
		const kept = before?.artifactId === entry.artifactId && !isAnswered ? before : undefined
		const { unconfirmed, unconfirmedAt, ...rest } = {
			unconfirmed: kept?.unconfirmed,
			unconfirmedAt: kept?.unconfirmedAt,
			...entry,
		}
		this.entries.set(path, unconfirmed ? { ...rest, unconfirmed, unconfirmedAt } : rest)
		this.save()
	}

	delete(path: string): void {
		if (this.entries.delete(path)) this.save()
	}

	clear(): void {
		this.entries.clear()
		this.save()
	}

	/** Resolves once every change so far is on disk, or writing it failed twice. */
	async flush(): Promise<void> {
		await this.saving
		// A write that failed left changes unsaved, so they get one more.
		if (this.changed) await (this.saving ??= this.saveUntilUnchanged())
	}

	private save(): void {
		this.changed = true
		this.saving ??= this.saveUntilUnchanged()
	}

	/**
	 * One write at a time. Changes made during a write share the next one. A write that fails leaves the
	 * record changed, with what it was writing and any change made meanwhile, so the next change or
	 * flush writes all of it.
	 */
	private async saveUntilUnchanged(): Promise<void> {
		const temporary = `${this.file}.${crypto.randomUUID()}.tmp`
		try {
			await mkdir(dirname(this.file), { recursive: true })
			while (this.changed) {
				this.changed = false
				await writeFile(temporary, JSON.stringify(Object.fromEntries(this.entries)))
				await rename(temporary, this.file)
			}
		} catch (error) {
			this.changed = true
			logger.error({ err: error, file: this.file }, 'Could not save the artifact record')
			Sentry.captureException(error, { tags: { error_type: 'artifact_record_save' } })
			await rm(temporary, { force: true }).catch(() => undefined)
		} finally {
			this.saving = undefined
		}
	}
}
