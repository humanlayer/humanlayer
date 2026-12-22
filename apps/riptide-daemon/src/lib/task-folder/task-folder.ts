// A task's folder on this host: the only code that changes the files in it on the cloud's behalf. It
// never destroys bytes the cloud doesn't have. decide.ts holds the rules, and the folder's record
// holds what they need to know: what this host and the cloud last agreed on for each path.

import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { foldName } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { isTextFile, MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactData } from '@/collections/types'
import { validateArtifactWritePath } from '@/lib/artifact-path-validation'
import { ARTIFACT_TRASH_DIRECTORY, isReservedArtifactTrashSubpath } from '@/lib/artifact-trash'
import logger from '@/logger'

import { compareFolder, type FolderComparison, holdsRecorded, isIn, type NamesOnDisk } from './compare-folder'
import { decideDelete, decideRow, type PathFacts } from './decide'
import type { FolderDiff, Move } from './diff-folder'
import { ArtifactDownloadError, type DownloadTiming, downloadFile, removeAbandonedDownloads } from './download'
import {
	type FileOnDisk,
	findLink,
	hashFormatOf,
	identifyFile,
	identifyFolder,
	identifyUnreadable,
	isUtf8File,
	moveFile,
	moveToTrash,
	openFile,
	relativeTrashPath,
	removeEmptyFolders,
	removeTrashCopies,
	replaceFile,
} from './files'
import { FolderRecord, type FolderRecordEntry } from './folder-record'
import { type Content, contentHashOf, isStoredInS3 } from './row-content'
import { NOTHING_IN_SHARED_FOLDERS, type SharedFolder, type SharedFolderReport, SharedFolders } from './shared-folders'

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

/** What a comparison needs to know beyond the folder itself. Both are read again for each look. */
export interface ScanContext {
	/** Every name a scan finds, which includes the older `rpi/` path. A file that is there isn't gone. */
	readonly listNames: () => Promise<NamesOnDisk>
	/** The task's artifacts, as far as this host knows them. */
	readonly listRows: () => readonly ArtifactData[]
}

/** Where the artifact is in the cloud if a move whose answer was lost happened after all. */
interface LostMoves {
	readonly maybeAt?: string[]
}

interface CloudChanges {
	readonly moves: readonly (Move & LostMoves)[]
	/** The server skips one whose artifact has other content by now, which this host may not know about. */
	readonly deletes: readonly (FolderDiff['deletes'][number] & LostMoves & { readonly contentHash: string })[]
}

interface AppliedMove extends Move {
	/**
	 * The path already had an artifact, which got the file as its new version. The one that moved there
	 * is deleted, with its comments and links.
	 */
	readonly isNewVersion: boolean
}

type ArtifactsAtPaths = readonly { readonly artifactId: string; readonly path: string }[]

export interface AppliedChanges {
	readonly moved: readonly AppliedMove[]
	readonly deleted: readonly string[]
	/** Moved files that the next scan looks at again. Saving one now would make a new artifact of it. */
	readonly postponed: readonly string[]
}

/** A file with bytes the cloud doesn't have, which a row from the cloud put in the trash. */
export interface TrashedFile {
	readonly path: string
	/**
	 * Where that version is now, as an agent names it: `.trash/plan.md`. Without it, a deleted file stayed at
	 * `path`, because it holds changes the cloud doesn't have, and the next scan saves it again.
	 */
	readonly trashed?: string
	/** The cloud deleted the file. Otherwise its newer version from the cloud is at `path` now. */
	readonly isDeleted: boolean
}

/**
 * How long a move or delete without an answer can still happen in the cloud. The call gives up after
 * 30 seconds, and a server doesn't take minutes more. After that, a row that looks like it is the cloud's,
 * such as a user's delete in the web app, and counts.
 */
export const UNCONFIRMED_FOR_MS = 10 * 60_000

/** This host asked to move or delete the artifact, got no answer, and the cloud can still do it. */
const isUnconfirmed = (entry: FolderRecordEntry | undefined): entry is FolderRecordEntry & { unconfirmed: string[] } =>
	entry?.unconfirmed !== undefined && Date.now() - (entry.unconfirmedAt ?? 0) < UNCONFIRMED_FOR_MS

const NOTHING_APPLIED: AppliedChanges = { moved: [], deleted: [], postponed: [] }

/** A program can remove a file and write it again. One that is still gone after this long was deleted. */
const VANISHED_FOR_MS = 500

/** A program that rewrites one file again and again would look like a delete each time. */
const VANISHED_AGAIN_FOR_MS = 30_000

/** How often to look whether such a file is back. */
const LOOK_FOR_VANISHED_MS = 1_000

/** Claude stops a command after 10 minutes. If one seems to run for longer than this, nobody heard that it ended. */
const MAX_COMMAND_MS = 15 * 60_000

/** A file that keeps changing is one a program is writing to. After this many tries, the next row or restart tries again. */
const MAX_ATTEMPTS = 5

/** Tries for a row that just arrived. Later tries come one at a time, with each scan and session. */
const DOWNLOAD_TRIES = 5

/** A file the cloud has and this host doesn't, or only in an older version. */
interface MissingFile {
	readonly row: ArtifactData
	isDownloading: boolean
}

export class TaskFolder {
	/** Folders of other tasks. Their files aren't this task's, so nothing else in this class touches them. */
	readonly shared: SharedFolders
	private readonly record: Promise<FolderRecord>
	/** The record once it is loaded. Changes that need it can then be queued at once, in the order they came. */
	private loadedRecord: FolderRecord | undefined
	/** The folder that the record is about. Another one at the same path doesn't count. */
	private identity: string | undefined
	/** The last thing queued for each path, which the next one waits for. */
	private readonly queues = new Map<string, Promise<unknown>>()
	/** Hashes this host saved for a path, oldest first. Rows for all but the last are echoes of saves that were replaced. */
	private readonly saves = new Map<string, string[]>()
	/**
	 * By path, hashes of files in S3 whose save didn't end well. The server can have saved the row and lost
	 * the answer, and then the row names bytes that S3 doesn't have. A row with one of them isn't agreement.
	 */
	private readonly unstored = new Map<string, Set<string>>()
	/** By path, the version of a file that the server refused as an old copy of an artifact that moved away. */
	private readonly staleCopies = new Map<string, { readonly version: string } & SavedFile>()
	/** By path. Whatever reaches a path next takes its entry out, which also ends the download. */
	private readonly missingFiles = new Map<string, MissingFile>()
	/** Rows that are still being applied. */
	private readonly arriving = new Set<Promise<void>>()
	/** Rows being written to the folder or deleting from it, without the downloads they start. `flush()` waits for these. */
	private readonly applying = new Set<Promise<unknown>>()
	/** For each artifact, where its rows that are still being applied put its file, oldest first. */
	private readonly arrivingAt = new Map<string, readonly string[]>()
	private lastScan: Promise<unknown> = Promise.resolve()
	/** Artifacts this host took away from a path. Their deleted rows say nothing about a file that is there now. */
	private readonly takenAway = new Map<string, string>()
	/**
	 * By path, artifacts that the cloud moved away from it while this host had them there: their rows
	 * came, or this host moved them itself and got an answer. So a file there now is a new one, not an
	 * old copy that the server must refuse.
	 */
	private readonly movedAway = new Map<string, Set<string>>()
	/** Paths of artifacts that this host deleted. If such a file vanishes again, something brought it back. */
	private readonly deletedBefore = new Set<string>()
	/** For each vanished file, when it was noticed, and the uploads that failed then. One of them can be that file, edited. */
	private readonly noticed = new Map<string, { readonly at: number; readonly failedUploads: readonly string[] }>()
	private failedUploads: ReadonlySet<string> = new Set()
	private isWatchingVanished = false
	/** By the old path, where a file went. Known from a patch, from a move in the cloud that the agent undid, or from an earlier scan. */
	private readonly namedMoves = new Map<string, string>()
	/** For each session, its commands that are running, and when they started. */
	private readonly commands = new Map<string, Map<string, number>>()
	/** Until an agent hears about them. Its edit would seem to be in place otherwise. */
	private trashed: TrashedFile[] = []
	/** How many times a comparison looked at the folder. */
	private looks = 0
	/** For each file, the last look that found it. */
	private readonly lastFound = new Map<string, number>()
	/** For each folder or file that can't be read, what it may hold, and the first look that saw it so. */
	private unreadable = new Map<string, { readonly identity: string | undefined; readonly since: number }>()

	constructor(
		private readonly paths: TaskFolderPaths,
		/** Asks the API for a new signed URL. */
		private readonly getDownloadUrl: (row: ArtifactData) => Promise<string>,
		private readonly downloadTiming?: DownloadTiming,
	) {
		this.shared = new SharedFolders(
			{
				storagePath: paths.storagePath,
				recordPath: paths.recordPath.replace(/\.json$/, '.shared.json'),
				temporaryFolder: this.temporaryFolder,
			},
			getDownloadUrl,
			downloadTiming,
		)
		this.record = this.loadRecord()
		removeAbandonedDownloads(this.temporaryFolder).catch((error: unknown) => {
			logger.warn({ err: error }, 'Task folder: could not remove old downloads')
		})
	}

	/**
	 * A scan takes a recorded file that isn't there as deleted. So the record starts with only the files
	 * that are there now: one that went missing while no daemon ran comes back with its row. A file that
	 * this host asked the cloud to move or delete without an answer stays recorded, as it would without a
	 * restart: the next scan asks again, and a late row of that change finds what the cloud had.
	 */
	private async loadRecord(): Promise<FolderRecord> {
		const { recordPath, storagePath } = this.paths
		const record = await FolderRecord.load(recordPath)
		try {
			await mkdir(storagePath, { recursive: true })
			this.identity = await identifyFolder(storagePath)
		} catch (error) {
			logger.warn({ err: error, storagePath }, 'Task folder: could not look at the folder')
		}
		await Promise.all(
			[...record.entriesNow()].map(async ([path, entry]) => {
				if (isUnconfirmed(entry)) return
				const file = await identifyFile(this.pathOf(path)).catch(() => undefined)
				if (file === undefined) record.delete(path)
			}),
		)
		await this.shared.whenLoaded()
		this.loadedRecord = record
		return record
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
		const outcome = await this.trackApplying(this.apply(row))
		const missing = this.missingFiles.get(row.file_name)
		if (outcome === 'needs-content' && missing?.row === row) await this.download(missing, DOWNLOAD_TRIES)
	}

	private async apply(row: ArtifactData) {
		const path = row.file_name
		const record = this.loadedRecord ?? (await this.record)
		if (this.shared.contains(path)) {
			logger.warn({ path, artifactId: row.id }, 'Task folder: ignored a row in a shared folder')
			return 'done'
		}
		const whereItCanBe = this.whereItCanBe(record, row)
		const arrivingAt = this.arrivingAt.get(row.id) ?? []
		this.arrivingAt.set(row.id, [...arrivingAt, path])
		this.stopDownloads(row)
		const content = isStoredInS3(row) ? undefined : { data: Buffer.from(row.content), hash: contentHashOf(row) }
		return this.exclusively([path, ...whereItCanBe], async () => {
			const formerPaths = record.pathsOf(row.id).filter((recorded) => recorded !== path)
			if (formerPaths.some((former) => !row.former_names?.includes(former))) {
				// This host moved the file after the cloud sent the row.
				logger.debug({ path, formerPaths }, 'Task folder: ignored a row from before a move')
				return 'done'
			}
			if (!(await this.isClearOfLinks([path, ...formerPaths], row.id))) return 'done'
			this.takenAway.delete(path)
			this.movedAway.get(path)?.delete(row.id) // it is back, so a copy here can be an old one again
			for (const former of formerPaths) await this.followMove(record, row, former)
			const result = await this.bringUpToDate(row, content)
			if (result === 'needs-content') this.missingFiles.set(path, { row, isDownloading: false })
			return result
		}).finally(() => {
			const [, ...later] = this.arrivingAt.get(row.id) ?? []
			if (later.length > 0) this.arrivingAt.set(row.id, later)
			else this.arrivingAt.delete(row.id)
		})
	}

	/** `flush()` waits for these. */
	private trackApplying<Result>(applying: Promise<Result>): Promise<Result> {
		this.applying.add(applying)
		const forget = () => this.applying.delete(applying)
		applying.then(forget, forget)
		return applying
	}

	/** What a row says replaces every download for its path, and for its artifact under an earlier name. */
	private stopDownloads(row: ArtifactData): void {
		for (const [path, file] of [...this.missingFiles])
			if (path === row.file_name || file.row.id === row.id) this.missingFiles.delete(path)
	}

	/** Where an artifact's file is, or will be once the rows before this one are applied. */
	private whereItCanBe(record: FolderRecord, row: ArtifactData): string[] {
		return record.pathsOf(row.id).concat(this.arrivingAt.get(row.id) ?? [])
	}

	/**
	 * The artifact was moved in the cloud, so its file moves here too. An edit that isn't saved yet
	 * stays where it is, and the next scan uploads it as a new file.
	 */
	private async followMove(record: FolderRecord, row: ArtifactData, from: string): Promise<void> {
		const entry = record.get(from)
		if (entry?.artifactId !== row.id) return
		this.forget(record, from)
		this.noteMovedAway(from, row.id)
		const disk = await openFile(this.pathOf(from))
		const to = row.file_name
		if (isUnconfirmed(entry) && entry.unconfirmed.includes(to) && !record.get(to)) {
			// This host asked for the move, and the agent can have undone it since, or moved, edited or deleted
			// the file. With the cloud's state in the record, the next scan finds out.
			// The cloud still lacks bytes that it lacked before the move, so the mark goes along.
			const { artifactId, hash, bytesMissing } = entry
			record.set(
				to,
				bytesMissing ? { artifactId, hash, version: '', bytesMissing } : { artifactId, hash, version: '' },
			)
			if (disk) this.nameMoves([{ from: to, to: from }])
			return
		}
		if (!disk || !(await holdsRecorded(disk, entry))) return
		const atTarget = await identifyFile(this.pathOf(to))
		if (atTarget === undefined || atTarget === (await identifyFile(this.pathOf(from)))) {
			await moveFile(this.pathOf(from), this.pathOf(to))
			this.lastFound.set(to, this.looks)
			// The cloud moved the artifact, so a move or delete that had no answer either happened or can't any more.
			record.set(to, { ...entry, unconfirmed: undefined })
			logger.info({ from, to }, 'Task folder: moved a file, as in the cloud')
		} else {
			// Another file has the name here, and the row decides what happens to it. The trashed file holds the
			// recorded content, which the cloud has, unless its bytes never reached S3.
			const trashed = await moveToTrash(this.paths.storagePath, from)
			if (entry.bytesMissing) this.noteTrashed(to, trashed, false)
		}
		await removeEmptyFolders(this.paths.storagePath, from)
	}

	/**
	 * Files in the cloud that are not on this host in their newest version. Waits up to `waitMs` for
	 * rows that are still arriving.
	 */
	async missing(waitMs: number): Promise<string[]> {
		const arrived = Promise.allSettled([...this.arriving, this.shared.arrived()])
		await Promise.race([arrived, sleep(waitMs, undefined, { ref: false })])
		return [...this.missingFiles.keys(), ...this.shared.missing()].sort()
	}

	/** Tries once more to download each missing file, in the background. */
	retryMissing(): void {
		this.shared.retryMissing()
		for (const file of this.missingFiles.values()) {
			if (file.isDownloading) continue
			this.trackArrival(this.download(file, 1)).catch((error: unknown) => {
				if (error instanceof ArtifactDownloadError) return // logged with each try
				logger.error({ err: error, path: file.row.file_name }, 'Task folder: could not write a download')
			})
		}
	}

	/** Files that rows put in the trash since the last call. Each is for the next agent of the task, in any session. */
	takeTrashed(): TrashedFile[] {
		return this.trashed.splice(0)
	}

	/** Runs scans of this folder one after another, so two sessions never send the same file at once. */
	scan<Result>(run: () => Promise<Result>): Promise<Result> {
		this.retryMissing()
		const scan = this.lastScan.then(run, run)
		this.lastScan = scan
		return scan
	}

	/**
	 * A command can move files away and bring them back, which no scan can tell from a delete. So moves
	 * and deletes wait until no command runs, and the scan after the last one applies them.
	 *
	 * A program a command starts in the background (`&`, `nohup`) can still change files after the command
	 * ends, and nothing here can see when it stops. What it does then counts like an agent's own change. That
	 * can't lose bytes: a delete needs two looks, every delete is soft, and a file that comes back brings its
	 * artifact back. At worst an artifact is deleted and restored.
	 */
	commandStarted(sessionId: string, commandId: string): void {
		const commands = this.commands.get(sessionId) ?? new Map<string, number>()
		this.commands.set(sessionId, commands.set(commandId, Date.now()))
	}

	/** Whether nobody had said so before. */
	commandEnded(sessionId: string, commandId: string): boolean {
		return this.commands.get(sessionId)?.delete(commandId) ?? false
	}

	allCommandsEnded(sessionId: string): void {
		this.commands.delete(sessionId)
	}

	private isCommandRunning(): boolean {
		const earliest = Date.now() - MAX_COMMAND_MS
		return [...this.commands.values()].some((commands) =>
			[...commands.values()].some((startedAt) => startedAt > earliest),
		)
	}

	/** Remembers where files went, for the next comparisons. Without this, a moved file with an edit is a new one. */
	nameMoves(moves: readonly Pick<Move, 'from' | 'to'>[]): void {
		for (const { from, to } of moves) {
			for (const [first, via] of this.namedMoves) if (via === from) this.namedMoves.set(first, to)
			this.namedMoves.set(from, to)
		}
	}

	/**
	 * What an agent did to the folder, as far as the files show it. Undefined when the folder itself was
	 * removed: that says nothing about its files, so they are all downloaded again.
	 */
	async compare({ listNames, listRows }: ScanContext): Promise<FolderComparison | undefined> {
		const record = await this.record
		if (!(await this.isSameFolder())) {
			await this.startOver(record, listRows())
			return undefined
		}
		const elsewhere = await listNames()
		const comparison = await compareFolder({
			folder: this.paths.storagePath,
			recorded: record.entriesNow(),
			elsewhere,
			named: this.namedMoves,
			isShared: (path) => this.shared.contains(path),
		})
		for (const path of comparison.unclear) this.forget(record, path)
		for (const from of [...this.namedMoves.keys()])
			if (comparison.versions.has(from) || !record.get(from)) this.namedMoves.delete(from)
		await this.noteLook(record, comparison)
		await this.shared.makeCopiesWritable([...comparison.versions.keys()].filter((path) => !record.get(path)))
		return comparison
	}

	/** Remembers which files a look found, and since when what it couldn't read is as it is now. */
	private async noteLook(record: FolderRecord, { versions, unreadable }: FolderComparison): Promise<void> {
		const look = ++this.looks
		for (const path of versions.keys()) this.lastFound.set(path, look)
		for (const path of [...this.lastFound.keys()])
			if (!versions.has(path) && !record.get(path)) this.lastFound.delete(path)
		const before = this.unreadable
		this.unreadable = new Map()
		for (const name of unreadable) {
			const identity = await identifyUnreadable(this.pathOf(name))
			const seen = before.get(name)
			const isSame = identity !== undefined && seen?.identity === identity
			this.unreadable.set(name, { identity, since: isSame ? seen.since : look })
		}
	}

	/**
	 * A file that vanished can be in a folder that can't be read, or be a file that can't be read. Not if
	 * a look found it where it was after that folder or file last changed. A look lists the files before
	 * it looks at what it can't read, so a program that moves a file in there between the two isn't
	 * noticed. Then the artifact is in the cloud's trash, and the file comes back as a new one once it
	 * can be read.
	 */
	private mayBeUnreadable(path: string): boolean {
		const found = this.lastFound.get(path) ?? 0
		return [...this.unreadable.values()].some(({ since }) => since > found)
	}

	/** Follows these folders of other tasks from now on, and no others. */
	setSharedFolders(folders: readonly SharedFolder[]): Promise<void> {
		return this.shared.setFolders(folders, () => this.leaveToSharedFolders())
	}

	/**
	 * The server shares a folder only under a name that no file of this task uses. So a file this host
	 * still has there was deleted in the cloud, and goes to the trash as its row would do.
	 */
	private async leaveToSharedFolders(): Promise<void> {
		const record = await this.record
		const paths = [...record.entriesNow().keys()].filter((path) => this.shared.contains(path))
		await this.exclusively(paths, async () => {
			for (const path of paths) {
				const entry = record.get(path)
				const disk = entry && (await openFile(this.pathOf(path)))
				if (disk && (await holdsRecorded(disk, entry)) && (await this.isClearOfLinks([path], entry.artifactId)))
					await moveToTrash(this.paths.storagePath, path)
				this.forget(record, path)
			}
		})
	}

	/**
	 * Undoes what an agent did in shared folders. With the names that a scan found, a file of this task
	 * that was moved into one goes back, before a comparison could take it for deleted.
	 */
	async restoreSharedFolders(listNames?: ScanContext['listNames']): Promise<SharedFolderReport> {
		const record = await this.record
		if (!this.shared.isInUse) return NOTHING_IN_SHARED_FOLDERS
		const vanished = new Map<string, FolderRecordEntry>()
		if (listNames && (await this.isSameFolder())) {
			const { names, unreadable } = await listNames()
			for (const [path, entry] of record.entriesNow()) {
				if (names.has(path) || this.shared.contains(path) || unreadable.some((name) => isIn(name, path)))
					continue
				if ((await identifyFile(this.pathOf(path))) === undefined) vanished.set(path, entry)
			}
		}
		return this.shared.restore(vanished)
	}

	/**
	 * Sends the moves and deletes that `first` found, if a second look finds them too. They go in one
	 * call, and their paths wait until the record has the answer. Rejects if the call does, and then the
	 * next scan finds the same changes.
	 */
	async applyChanges(
		first: FolderComparison,
		context: ScanContext & {
			/** Files this scan couldn't save. */
			readonly failedUploads: ReadonlySet<string>
			readonly signal?: AbortSignal
			/** Does another scan for the files that aren't gone for long enough yet, because no command may follow. */
			readonly lookAgain: () => Promise<void>
			readonly send: (
				changes: CloudChanges,
			) => Promise<{ readonly moved: ArtifactsAtPaths; readonly deleted: ArtifactsAtPaths }>
		},
	): Promise<AppliedChanges> {
		const waiting = this.findWaitingDeletes(first.vanished, context.failedUploads)
		this.watchVanished(context.lookAgain).catch((error: unknown) => {
			logger.warn({ err: error }, 'Task folder: could not look again for files that vanished')
		})
		// A file that may be where this host can't read stays recorded, so a later look can find it.
		const mustWait = (path: string) => waiting.has(path) || this.mayBeUnreadable(path)
		const isAllWaiting = [...first.vanished.keys()].every(mustWait)
		if (first.diff.moves.length === 0 && isAllWaiting) return NOTHING_APPLIED
		const notNow: AppliedChanges = { ...NOTHING_APPLIED, postponed: first.diff.moves.map((move) => move.to) }
		if (this.isCommandRunning()) return notNow

		await sleep(VANISHED_FOR_MS)
		const second = await this.compare(context)
		if (!second) return NOTHING_APPLIED
		if (this.isCommandRunning()) return notNow
		const moves = second.diff.moves.filter(({ from, to }) =>
			first.diff.moves.some((move) => move.from === from && move.to === to),
		)
		const movedAway = new Set(second.diff.moves.map((move) => move.from))
		const gone = new Map(
			[...second.vanished].filter(
				([path]) => first.vanished.has(path) && !movedAway.has(path) && !mustWait(path),
			),
		)
		const rows = context.listRows()
		const deletes = second.diff.deletes.flatMap((deleted) => {
			const entry = gone.get(deleted.path)
			if (!entry || !this.isNewestVersion(deleted.path, entry, rows)) return []
			return [{ ...deleted, contentHash: entry.hash }]
		})

		const paths = [...moves.flatMap(({ from, to }) => [from, to]), ...gone.keys()]
		return this.exclusively(paths, async () => {
			const record = await this.record
			const isStillTrue = await this.isStillTrue(record, second, { moves, deletes })
			if (context.signal?.aborted || !isStillTrue) return notNow
			const hasChanges = moves.length > 0 || deletes.length > 0
			if (hasChanges) await this.recordUnconfirmed(record, { moves, deletes })
			this.nameMoves(moves) // if the call fails, the agent can edit a moved file before the next one
			const answer = hasChanges
				? await context.send(this.withLostMoves(record, { moves, deletes }))
				: { moved: [], deleted: [] }
			const moved = this.recordMoves(record, moves, answer.moved, context.listRows())
			for (const { artifactId, path } of deletes) this.takenAway.set(path, artifactId)
			const deleted = answer.deleted.map(({ path }) => path)
			// A file that is gone but wasn't deleted in the cloud comes back with its next row. If the cloud
			// has a newer version that is downloading, the agent deleted one it hadn't seen, and that one lands.
			for (const path of gone.keys()) {
				const download = this.missingFiles.get(path)
				this.forget(record, path)
				if (download && !deleted.includes(path)) this.missingFiles.set(path, download)
			}
			for (const path of deleted) this.deletedBefore.add(path)
			return { moved, deleted, postponed: [] }
		})
	}

	private withLostMoves(record: FolderRecord, { moves, deletes }: CloudChanges): CloudChanges {
		const maybeAt = (path: string) => {
			const entry = record.get(path)
			return isUnconfirmed(entry) ? entry.unconfirmed : undefined
		}
		return {
			moves: moves.map((move) => ({ ...move, maybeAt: maybeAt(move.from) })),
			deletes: deletes.map((deleted) => ({ ...deleted, maybeAt: maybeAt(deleted.path) })),
		}
	}

	/** Done before the call, so it counts too if the daemon stops before the answer. An answer removes it again. */
	private async recordUnconfirmed(record: FolderRecord, { moves, deletes }: CloudChanges): Promise<void> {
		const add = (path: string, movedTo: readonly string[]) => {
			const entry = record.get(path)
			if (!entry) return
			const before = isUnconfirmed(entry) ? entry.unconfirmed : []
			const unconfirmed = [...new Set([...before, ...movedTo])]
			record.set(path, { ...entry, unconfirmed, unconfirmedAt: Date.now() })
		}
		for (const { from, to } of moves) add(from, [to])
		for (const { path } of deletes) add(path, [])
		await record.flush()
	}

	/**
	 * Forgets files that vanished, when the server can't move or delete them. They come back with their
	 * next row, and no later scan takes them for new deletes.
	 */
	async forgetVanished({ vanished }: FolderComparison): Promise<void> {
		const record = await this.record
		await this.exclusively([...vanished.keys()], async () => {
			for (const [path, entry] of vanished) if (isSameEntry(record.get(path), entry)) this.forget(record, path)
		})
	}

	private forget(record: FolderRecord, path: string): void {
		record.delete(path)
		this.saves.delete(path)
		this.missingFiles.delete(path)
		this.noticed.delete(path)
	}

	private async isSameFolder(): Promise<boolean> {
		return this.identity !== undefined && (await identifyFolder(this.paths.storagePath)) === this.identity
	}

	/** The folder is gone, or a new one has its path. So the record is about files that were never in it. */
	private async startOver(record: FolderRecord, rows: readonly ArtifactData[]): Promise<void> {
		const { storagePath } = this.paths
		logger.warn({ storagePath }, 'Task folder: the folder was removed, so its files are downloaded again')
		const bytesMissing = [...record.entriesNow()].filter(([, entry]) => entry.bytesMissing)
		record.clear()
		this.saves.clear()
		this.noticed.clear()
		this.staleCopies.clear()
		await mkdir(storagePath, { recursive: true })
		this.identity = await identifyFolder(storagePath)
		// A file with the content whose bytes S3 never got is still the only copy, wherever this folder came from.
		for (const [path, { artifactId, hash }] of bytesMissing) {
			if ((await this.findLink(path)) !== undefined) continue
			const disk = await openFile(this.pathOf(path))
			if (disk && (await disk.hash(hashFormatOf(hash))) === hash)
				record.set(path, { artifactId, hash, version: '', bytesMissing: true })
		}
		for (const row of rows) {
			const path = row.file_name
			if (row.is_deleted || isReservedArtifactTrashSubpath(path) || this.shared.contains(path)) continue
			if (!validateArtifactWritePath(path, storagePath).valid) continue
			if ((await identifyFile(this.pathOf(path))) !== undefined) continue // a new file, which this scan uploads
			this.applyRow(row).catch((error: unknown) => {
				if (error instanceof ArtifactDownloadError) return // logged with each try
				logger.error({ err: error, path }, 'Task folder: could not write a file again')
			})
		}
	}

	/**
	 * Deletes that must wait. A file that failed to upload in the same scan can be the deleted one after
	 * an edit, and then the cloud would have neither. Files that already failed before don't count. A
	 * file that came back after an earlier delete must be gone for longer.
	 */
	private findWaitingDeletes(
		vanished: ReadonlyMap<string, FolderRecordEntry>,
		failed: ReadonlySet<string>,
	): ReadonlySet<string> {
		const newlyFailed = [...failed].filter((path) => !this.failedUploads.has(path))
		this.failedUploads = new Set(failed)
		for (const path of [...this.noticed.keys()]) if (!vanished.has(path)) this.noticed.delete(path)
		for (const path of vanished.keys())
			if (!this.noticed.has(path)) this.noticed.set(path, { at: Date.now(), failedUploads: newlyFailed })
		const waiting = new Set(this.tooEarlyToDelete())
		for (const [path, { failedUploads }] of this.noticed)
			if (failedUploads.some((upload) => failed.has(upload))) waiting.add(path)
		return waiting
	}

	private tooEarlyToDelete(): string[] {
		const latest = Date.now() - VANISHED_AGAIN_FOR_MS
		return [...this.noticed].flatMap(([path, { at }]) =>
			this.deletedBefore.has(path) && at > latest ? [path] : [],
		)
	}

	/** Keeps looking at the files that it is too early to delete. One that comes back meanwhile wasn't deleted. */
	private async watchVanished(lookAgain: () => Promise<void>): Promise<void> {
		if (this.isWatchingVanished) return
		const watched = new Set<string>()
		this.isWatchingVanished = true
		try {
			for (let early = this.tooEarlyToDelete(); early.length > 0; early = this.tooEarlyToDelete()) {
				for (const path of early) watched.add(path)
				await sleep(LOOK_FOR_VANISHED_MS, undefined, { ref: false })
				for (const path of watched)
					if ((await identifyFile(this.pathOf(path))) !== undefined) this.noticed.delete(path)
			}
		} finally {
			this.isWatchingVanished = false
		}
		if ([...watched].some((path) => this.noticed.has(path))) await lookAgain()
	}

	/** Whether the cloud has nothing newer than the file that was deleted here. */
	private isNewestVersion(path: string, entry: FolderRecordEntry, rows: readonly ArtifactData[]): boolean {
		const row = rows.find((artifact) => artifact.id === entry.artifactId)
		const saves = this.saves.get(path) ?? []
		if (!row) return saves.includes(entry.hash) // saved here a moment ago, and the row isn't back yet
		if (row.is_deleted || row.file_name !== path) return false
		const hash = contentHashOf(row)
		return hash === entry.hash || saves.includes(hash)
	}

	/** The last look before the cloud changes. Nothing else in this class can touch these paths now. */
	private async isStillTrue(record: FolderRecord, seen: FolderComparison, changes: CloudChanges): Promise<boolean> {
		const targets = new Set(changes.moves.map((move) => move.to))
		const fileAt = (path: string) => identifyFile(this.pathOf(path))
		const isGone = async (path: string) =>
			isSameEntry(record.get(path), seen.vanished.get(path)) && (await fileAt(path)) === undefined
		for (const { from, to } of changes.moves) {
			if ((await openFile(this.pathOf(to)))?.version !== seen.versions.get(to)) return false
			// Another file took this one's place, or only the case of its name changed.
			if (targets.has(from) || (await fileAt(from)) === (await fileAt(to))) continue
			if (!(await isGone(from))) return false
		}
		for (const { path } of changes.deletes) if (!(await isGone(path))) return false
		return this.isSameFolder()
	}

	/**
	 * Returns the moves that the server didn't skip. The scan uploads the others as new files. When the
	 * server skipped one although its artifact is still where this host saw it, the target is most likely
	 * in a folder that another task shares with this one, which this host hasn't heard of yet. Then the
	 * server refuses the upload too, and the file stays recorded where it was, so that the shared folder
	 * sends it back there. If the row is old instead, the artifact's next row says where it went.
	 */
	private recordMoves(
		record: FolderRecord,
		moves: readonly Move[],
		moved: ArtifactsAtPaths,
		rows: readonly ArtifactData[],
	): AppliedMove[] {
		const artifactAt = new Map(moved.map(({ artifactId, path }) => [path, artifactId]))
		const before = record.entriesNow()
		for (const { artifactId, from } of moves) {
			this.forget(record, from)
			this.takenAway.set(from, artifactId)
		}
		const applied = moves.flatMap((move) => {
			const { from, to } = move
			const entry = before.get(from)
			const artifactId = artifactAt.get(to)
			if (!entry || !artifactId) return []
			this.noteMovedAway(from, move.artifactId)
			this.movedAway.get(to)?.delete(move.artifactId)
			this.missingFiles.delete(to)
			this.saves.set(to, (this.saves.get(to) ?? []).concat(entry.hash))
			record.set(to, { ...entry, artifactId, version: '', unconfirmed: undefined })
			return [{ ...move, isNewVersion: artifactId !== move.artifactId }]
		})
		for (const { artifactId, from, to } of moves) {
			const entry = before.get(from)
			const row = rows.find((artifact) => artifact.id === artifactId)
			const isStillThere = row !== undefined && !row.is_deleted && row.file_name === from
			if (!entry || artifactAt.has(to) || !isStillThere || record.get(from)) continue
			this.takenAway.delete(from)
			record.set(from, { ...entry, unconfirmed: undefined }) // the answer says the move didn't happen
		}
		return applied
	}

	private noteMovedAway(path: string, artifactId: string): void {
		this.movedAway.set(path, (this.movedAway.get(path) ?? new Set()).add(artifactId))
	}

	/**
	 * Artifacts that moved away from this path, as far as this host knows. A save of the file there says
	 * so, and the server saves it as a new file instead of refusing it as an old copy of them. The newest
	 * 100, which is the most a save takes.
	 */
	knownMovedAway(path: string): string[] {
		return Array.from(this.movedAway.get(path) ?? []).slice(-100)
	}

	/** Moves the file of a deleted artifact to the trash, unless it holds an edit the cloud doesn't have. */
	applyDelete(row: ArtifactData): Promise<void> {
		return this.trackApplying(this.removeFiles(row))
	}

	private async removeFiles(row: ArtifactData): Promise<void> {
		const record = this.loadedRecord ?? (await this.record)
		this.stopDownloads(row)
		// This host may not have heard yet that the file was moved before it was deleted.
		const formerPaths = this.whereItCanBe(record, row).filter((path) => row.former_names?.includes(path))
		await Promise.all([...new Set([row.file_name, ...formerPaths])].map((path) => this.removeFile(row, path)))
	}

	private async removeFile(row: ArtifactData, path: string): Promise<void> {
		await this.exclusively([path], async () => {
			if (this.takenAway.get(path) === row.id) return
			const record = await this.record
			const entry = record.get(path)
			if (this.shared.contains(path) && (!entry || this.shared.holds(path))) return
			// Another artifact can have the name now. A former name counts only while the file is still there.
			const isItsFile = entry?.artifactId === row.id || (!entry && path === row.file_name)
			if (!isItsFile || !(await this.isClearOfLinks([path], row.id))) return
			const disk = await openFile(this.pathOf(path))
			if (disk && isUnconfirmed(entry)) {
				// This host asked for the delete, and the agent has undone it since. The next scan restores the artifact.
				this.forget(record, path)
				return
			}
			const facts = await this.factsAbout(row, path, disk, entry)
			const decision = decideDelete({ ...facts, hasRecords: record.existed })
			logger.debug({ path, decision }, 'Task folder: artifact deleted')
			if (decision === 'leave') {
				// The next scan brings the artifact back, so the agent hears why the delete didn't happen.
				this.trashed.push({ path, isDeleted: true })
				return
			}
			if (decision === 'trash') {
				const trashed = await moveToTrash(this.paths.storagePath, path)
				// The cloud's trash has its own version of the file, so only another one is news. Unless that
				// version's bytes never reached S3: then this file is the only copy.
				const isNews = entry?.bytesMissing || (facts.disk !== facts.row && facts.disk !== facts.record)
				if (isNews) this.noteTrashed(path, trashed, true)
				await removeEmptyFolders(this.paths.storagePath, path)
			}
			record.delete(path)
			this.saves.delete(path)
		})
	}

	/**
	 * Uploads a file's content and remembers that the cloud has it. Rows for the same path wait, so
	 * an echo can't arrive before its save is recorded. If the upload fails, nothing here changes.
	 */
	async save<Result extends { artifactId: string; isStaleCopy?: boolean }>(
		path: string,
		hash: string,
		/** Calls `rowSaved` if the artifact row names this content before its bytes are in S3. */
		upload: (rowSaved: (artifactId: string) => Promise<void>) => Promise<Result>,
	): Promise<Result> {
		return this.exclusively([path], async () => {
			const record = await this.record
			const before = record.get(path)
			const saves = this.saves.get(path) ?? []
			if (saves.at(-1) !== hash) this.saves.set(path, [...saves, hash])
			// Marked before the call that can save the row and lose its answer.
			const unstored = this.unstored.get(path) ?? new Set()
			if (hashFormatOf(hash) === 'bytes') this.unstored.set(path, unstored.add(hash))

			const result = await upload(async (artifactId) => {
				record.set(path, { artifactId, hash, version: '', bytesMissing: true })
				await record.flush()
			})
			unstored.delete(hash) // the bytes are stored, or nothing was saved
			if (unstored.size === 0) this.unstored.delete(path)
			if (result.isStaleCopy) {
				// The artifact is at another path, so the record doesn't say it is here too.
				if (saves.length > 0) this.saves.set(path, saves)
				else this.saves.delete(path)
				const disk = await openFile(this.pathOf(path))
				if (disk && (await disk.hash(hashFormatOf(hash))) === hash)
					this.staleCopies.set(path, { version: disk.version, artifactId: result.artifactId, hash })
				return result
			}
			this.staleCopies.delete(path)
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
		return this.exclusively([path], async () => {
			const disk = await openFile(file)
			if (!disk) return undefined
			// Sending it again would only be refused again.
			const stale = this.staleCopies.get(path)
			if (stale?.version === disk.version && file === this.pathOf(path)) return stale
			const record = await this.record
			const entry = record.get(path)
			if (entry && !entry.bytesMissing) {
				if (entry.version === disk.version) return entry
				if (await holdsRecorded(disk, entry)) {
					if (this.shouldBecomeText(path, disk, entry.hash, findRow())) return undefined
					await this.recordVersion(record, path, entry, disk)
					return entry
				}
			}
			const row = findRow()
			// After this host took the artifact away from the path, its row here is an old one.
			if (!row || row.is_deleted || this.takenAway.get(path) === row.id) return undefined
			// The row is from before this host's last save. A file that was changed back to it is an edit too.
			const lastSave = this.saves.get(path)?.at(-1)
			if (lastSave !== undefined && lastSave !== row.content_hash) return undefined
			if (entry?.bytesMissing && entry.hash === row.content_hash) return undefined
			if (this.unstored.get(path)?.has(row.content_hash)) return undefined
			if ((await disk.hash(hashFormatOf(row.content_hash))) !== row.content_hash) return undefined
			if (this.shouldBecomeText(path, disk, row.content_hash, row)) return undefined
			const saved = { artifactId: row.id, hash: row.content_hash }
			await this.recordVersion(record, path, saved, disk)
			return saved
		})
	}

	/** Remembers that this version of a file is saved, unless the file isn't the one in this folder. */
	private async recordVersion(record: FolderRecord, path: string, saved: SavedFile, file: FileOnDisk): Promise<void> {
		if ((await openFile(this.pathOf(path)))?.version !== file.version) return
		const { artifactId, hash } = saved
		record.set(path, { artifactId, hash, version: this.versionToRecord(path, hash, file.version) })
	}

	/**
	 * Resolves once the rows being applied are written or deleted, and the record is on disk. Doesn't wait for
	 * downloads. A row can be behind an upload of the same file, so a daemon that stops sets `maxWaitMs`: what
	 * isn't applied by then comes again after the restart.
	 */
	async flush(maxWaitMs?: number): Promise<void> {
		// A row that came before the unsubscribe can still be writing.
		const applied = async () => {
			while (this.applying.size > 0) await Promise.allSettled([...this.applying])
		}
		await (maxWaitMs === undefined
			? applied()
			: Promise.race([applied(), sleep(maxWaitMs, undefined, { ref: false })]))
		await Promise.all([(await this.record).flush(), this.shared.flush()])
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
			await this.exclusively([path], async () => {
				if (!isStillMissing()) return
				if (await this.isClearOfLinks([path], row.id))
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
			const facts = await this.factsAbout(row, path, disk, entry)
			let decision = decideRow(facts)
			// The cloud has such a file only with its unreadable characters replaced, so these are its last real bytes.
			if (decision === 'write' && disk && isTextFile(path) && !(await isUtf8File(this.pathOf(path))))
				decision = 'trash-then-write'
			if (decision === 'leave') {
				logger.debug({ path }, 'Task folder: kept a file that is newer than its row')
				return 'done'
			}
			if (decision === 'record') {
				// The row's bytes never reached S3, so this file is still the only copy.
				if (entry?.bytesMissing && entry.hash === facts.row) return 'done'
				if (this.unstored.get(path)?.has(facts.row)) {
					record.set(path, { artifactId: row.id, hash: facts.row, version: '', bytesMissing: true })
					return 'done'
				}
				await this.recordContent(record, row, facts.row, disk?.version ?? '')
				return 'done'
			}
			if (content === undefined) return 'needs-content'

			if (decision === 'trash-then-write') {
				const trashed = await moveToTrash(this.paths.storagePath, path)
				logger.warn({ path, trashed }, 'Task folder: both sides changed; kept the local file in the trash')
				this.noteTrashed(path, trashed, false)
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

	private noteTrashed(path: string, trashed: string, isDeleted: boolean): void {
		this.trashed.push({ path, trashed: relativeTrashPath(this.paths.storagePath, trashed), isDeleted })
	}

	private async factsAbout(
		row: ArtifactData,
		path: string,
		disk: FileOnDisk | undefined,
		entry: FolderRecordEntry | undefined,
	): Promise<PathFacts> {
		const rowHash = contentHashOf(row)
		const format = hashFormatOf(rowHash)
		const isRecorded = disk !== undefined && entry !== undefined && (await holdsRecorded(disk, entry))
		const diskHash = isRecorded && hashFormatOf(entry.hash) === format ? entry.hash : await disk?.hash(format)
		let record = entry?.hash
		// Use the disk's hash, because the record's can be in the other format. Content whose bytes
		// never reached S3 was never agreed on.
		if (isRecorded) record = entry.bytesMissing ? undefined : diskHash
		// Without a file, the record says that this artifact's file was here and something removed it.
		if (!disk && (entry?.bytesMissing || entry?.artifactId !== row.id)) record = undefined
		return { disk: diskHash, row: rowHash, record, isEarlierSave: this.isEarlierSave(path, rowHash) }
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
			record.set(path, { ...saved, version: disk.version })
		} else if (before && (await holdsRecorded(disk, before))) {
			// A row replaced the file while this save waited. The disk holds that version and no edit,
			// so the record keeps saying so, and this save's own row replaces it.
			record.set(path, before)
		} else {
			record.set(path, { ...saved, version: '' }) // edited again since
		}
	}

	private async recordContent(record: FolderRecord, row: ArtifactData, hash: string, version: string): Promise<void> {
		const path = row.file_name
		record.set(path, { artifactId: row.id, hash, version: this.versionToRecord(path, hash, version) })
		// The file is there now, after the last look, so a folder that hasn't changed since can't hold it.
		this.lastFound.set(path, this.looks)
		await removeTrashCopies(this.paths.storagePath, path, hash)
	}

	/**
	 * The web app uploads .json files as S3 objects, and an agent's host turns them into text, which
	 * the app can show. Without a version, findSaved looks at the row each time and notices.
	 */
	private versionToRecord(path: string, hash: string, version: string): string {
		return isTextFile(path) && hashFormatOf(hash) === 'bytes' ? '' : version
	}

	private shouldBecomeText(path: string, disk: FileOnDisk, hash: string, row: ArtifactData | undefined): boolean {
		const canBeText = isTextFile(path) && disk.size <= MAX_ARTIFACT_TEXT_BYTES
		return canBeText && row !== undefined && isStoredInS3(row) && row.content_hash === hash
	}

	/** Waits for whatever is queued for any of these paths, then holds all of them until the change is done. */
	private exclusively<Result>(paths: readonly string[], change: () => Promise<Result>): Promise<Result> {
		const names = [...new Set(paths.map(foldName))]
		const next = Promise.allSettled(names.map(async (name) => this.queues.get(name))).then(change)
		for (const name of names) this.queues.set(name, next)
		const forget = () => {
			for (const name of names) if (this.queues.get(name) === next) this.queues.delete(name)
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

	/**
	 * Whether nothing on the way to these paths, or to their places in the trash, is a link. An agent can
	 * make one, and writing, moving or removing through it would change files outside the task folder.
	 * So such a path is left alone, as if its row had not arrived.
	 */
	private async isClearOfLinks(paths: readonly string[], artifactId: string): Promise<boolean> {
		for (const path of paths) {
			const link = (await this.findLink(path)) ?? (await this.findLink(`${ARTIFACT_TRASH_DIRECTORY}/${path}`))
			if (link === undefined) continue
			logger.warn({ path, link, artifactId }, 'Task folder: left a file alone because a link is on its way')
			return false
		}
		return true
	}

	private findLink(path: string): Promise<string | undefined> {
		return findLink(this.paths.storagePath, path)
	}
}

const isSameEntry = (one: FolderRecordEntry | undefined, other: FolderRecordEntry | undefined) =>
	one !== undefined && one.artifactId === other?.artifactId && one.hash === other.hash
