// The folders that other tasks share with this one. Each is a read-only copy of a folder in its
// source task: the source's rows decide what is in it, and nothing here ever reaches the cloud. What
// an agent does in one is undone, but its bytes are kept: an edited file goes to `.trash/`, a file
// that was moved in goes back, and a new file stays where it is.

import { chmod, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { foldName } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { isSyncableSubpath, SHARED_FOLDERS_FILE } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactData } from '@/collections/types'
import { Sentry } from '@/instrument'
import { validateArtifactWritePath } from '@/lib/artifact-path-validation'
import { ARTIFACT_TRASH_DIRECTORY } from '@/lib/artifact-trash'
import logger from '@/logger'

import { holdsRecorded } from './compare-folder'
import { ArtifactDownloadError, type DownloadTiming, downloadFile } from './download'
import {
	findLink,
	hashFormatOf,
	identifyFile,
	isMissing,
	listFolder,
	moveFile,
	moveToTrash,
	removeEmptyFolders,
	openFile,
	relativeTrashPath,
	replaceFile,
} from './files'
import { FolderRecord, type FolderRecordEntry } from './folder-record'
import { type Content, contentHashOf, isStoredInS3 } from './row-content'

export interface SharedFolder {
	/** What the folder is called in this task: one name, at the top level. */
	readonly name: string
	readonly sourceTaskId: string
	/** Undefined when this host doesn't have the source task. */
	readonly sourceTaskName?: string
	readonly sourcePath: string
}

/** What an agent did to a source's file, which is undone. */
export interface SharedFileChange {
	readonly path: string
	/** Where the agent's version is now. Undefined when the agent removed the file. */
	readonly trashed?: string
	/** The source doesn't have the file any more, so no original is back. */
	readonly isGone?: true
}

export interface SharedFolderReport {
	readonly undone: readonly SharedFileChange[]
	/** This task's own files, which an agent moved into a shared folder. */
	readonly movedBack: readonly { readonly from: string; readonly to: string }[]
	/** Files that aren't the source's. They stay where they are, on this host only. */
	readonly localOnly: readonly { readonly path: string; readonly version: string }[]
}

export const NOTHING_IN_SHARED_FOLDERS: SharedFolderReport = { undone: [], movedBack: [], localOnly: [] }

const READ_ONLY = 0o444
const OWNER_CAN_WRITE = 0o200

/** A file that keeps changing is one a program is writing to. The next scan tries again. */
const MAX_ATTEMPTS = 5

/** Tries for a file that the source just got. Later tries come one at a time, with each scan and session. */
const DOWNLOAD_TRIES = 5

/** How long an agent waits for the originals of the files it changed. */
const RESTORE_WAIT_MS = 5_000

interface Download {
	readonly row: ArtifactData
	readonly hash: string
	isRunning: boolean
}

export class SharedFolders {
	/** What this host wrote in shared folders. Its paths start with the folder's name, so it also says which names are shared before the cloud does. */
	private readonly record: Promise<FolderRecord>
	private loadedRecord: FolderRecord | undefined
	/** By name. The files are the source's newest rows by their path here, or undefined while nobody knows them. */
	private folders = new Map<string, { folder: SharedFolder; files: ReadonlyMap<string, ArtifactData> | undefined }>()
	/** Folded names of every folder that is shared, or was and still has files here. */
	private names: ReadonlySet<string> = new Set()
	/** What the list of these names at the folder's root says, as far as this host wrote it. Undefined before it did. */
	private listed: string | undefined
	/** Changes to the disk, one after another. */
	private queue: Promise<unknown> = Promise.resolve()
	/** Files that aren't here in their newest version, by path. */
	private readonly downloads = new Map<string, Download>()
	private readonly arriving = new Set<Promise<void>>()
	/** What agents did since the last report. */
	private undone = new Map<string, SharedFileChange>()
	/** The files that weren't the source's at the last report, with their version. */
	private localOnly: ReadonlyMap<string, string> = new Map()

	constructor(
		private readonly paths: {
			readonly storagePath: string
			readonly recordPath: string
			readonly temporaryFolder: string
		},
		private readonly getDownloadUrl: (row: ArtifactData) => Promise<string>,
		private readonly downloadTiming?: DownloadTiming,
	) {
		this.record = this.loadRecord()
	}

	/** A file that went away while no daemon ran comes back without telling an agent that it removed it. */
	private async loadRecord(): Promise<FolderRecord> {
		const record = await FolderRecord.load(this.paths.recordPath)
		await Promise.all(
			[...record.entriesNow().keys()].map(async (path) => {
				const file = await identifyFile(this.pathOf(path)).catch(() => undefined)
				if (file === undefined) record.delete(path)
			}),
		)
		this.loadedRecord = record
		this.refreshNames()
		await this.writeList()
		return record
	}

	/** After this, `contains` also knows the folders from before a restart. */
	async whenLoaded(): Promise<void> {
		await this.record
	}

	/** False when there is nothing to restore and nothing to report. */
	get isInUse(): boolean {
		return this.names.size > 0 || this.undone.size > 0
	}

	/** Whether a path is a shared folder or something in it, in any spelling that a disk may treat as the same. */
	contains(path: string): boolean {
		return this.names.has(foldName(topFolderOf(path)))
	}

	/** Whether the file at this path is the source's. */
	holds(path: string): boolean {
		return this.loadedRecord?.get(path) !== undefined
	}

	/** The shared folder that a path is in. Undefined before the cloud said so, even if `contains` is true. */
	folderOf(path: string): SharedFolder | undefined {
		const name = foldName(topFolderOf(path))
		return [...this.folders.values()].find(({ folder }) => foldName(folder.name) === name)?.folder
	}

	/** Every shared folder, and whether any of its files are known. */
	list(): { folder: SharedFolder; isEmpty: boolean }[] {
		return [...this.folders.values()].map(({ folder, files }) => ({ folder, isEmpty: !files?.size }))
	}

	missing(): string[] {
		return [...this.downloads.keys()]
	}

	/**
	 * Follows this list of folders from now on. A folder that isn't in it any more goes away, with the
	 * files in it that came from its source. `makeRoom` runs before anything is written.
	 */
	setFolders(folders: readonly SharedFolder[], makeRoom: () => Promise<void> = async () => {}): Promise<void> {
		const before = this.folders
		const kept = new Set<string>()
		this.folders = new Map(
			folders.map((folder) => {
				const known = before.get(folder.name)
				const isSame =
					known?.folder.sourceTaskId === folder.sourceTaskId && known.folder.sourcePath === folder.sourcePath
				if (isSame) kept.add(folder.name)
				return [folder.name, { folder, files: isSame ? known.files : undefined }]
			}),
		)
		// A download for a folder that is gone, or comes from another source now, must not write its file.
		for (const path of [...this.downloads.keys()]) if (!kept.has(topFolderOf(path))) this.downloads.delete(path)
		this.refreshNames()
		return this.inTurn(async (record) => {
			await makeRoom()
			for (const path of record.entriesNow().keys())
				if (!this.folders.has(topFolderOf(path))) await this.attempt(path, () => this.takeAway(record, path))
			this.refreshNames()
			await this.writeList()
		})
	}

	/** Makes a folder's files match these rows, which have to be all the rows that this host may read. */
	setFiles(name: string, rows: readonly ArtifactData[]): Promise<void> {
		const shared = this.folders.get(name)
		if (!shared) return Promise.resolve()
		shared.files = filesFrom(shared.folder, rows, this.paths.storagePath)
		return this.inTurn((record) => this.bringUpToDate(record, name))
	}

	/**
	 * Undoes what an agent did in shared folders, and says what that was since the last report.
	 * `vanished` are this task's own files that are gone from their place. One that was moved into a
	 * shared folder goes back, so nobody takes it for deleted.
	 */
	async restore(vanished: ReadonlyMap<string, FolderRecordEntry> = new Map()): Promise<SharedFolderReport> {
		const before = new Set(this.arriving)
		const movedBack = await this.inTurn(async (record) => {
			const moved = await this.moveBack(record, vanished)
			for (const name of this.folders.keys()) await this.bringUpToDate(record, name)
			return moved
		})
		const originals = [...this.arriving].filter((arrival) => !before.has(arrival))
		if (originals.length > 0) {
			await Promise.race([Promise.allSettled(originals), sleep(RESTORE_WAIT_MS, undefined, { ref: false })])
		}
		return this.inTurn(async (record) => {
			const undone = [...this.undone.values()]
			this.undone = new Map()
			this.localOnly = await this.findLocalOnly(record)
			const localOnly = [...this.localOnly].map(([path, version]) => ({ path, version }))
			return { undone, movedBack, localOnly }
		})
	}

	/** Tries once more to download each missing file, in the background. */
	retryMissing(): void {
		for (const [path, download] of this.downloads) if (!download.isRunning) this.start(path, download, 1)
	}

	/** Waits for downloads that are running. */
	async arrived(): Promise<void> {
		await this.queue
		await Promise.allSettled([...this.arriving])
	}

	/** A copy of a shared file keeps its mode. Outside the shared folder it is an ordinary file, so an agent can edit it. */
	async makeCopiesWritable(paths: Iterable<string>): Promise<void> {
		if (!this.isInUse) return
		const hashes = new Set([...(await this.record).entriesNow().values()].map((entry) => entry.hash))
		const formats = new Set([...hashes].map(hashFormatOf))
		for (const path of paths) {
			if (this.contains(path)) continue
			const file = await openFile(this.pathOf(path))
			if (!file || (file.mode & OWNER_CAN_WRITE) !== 0) continue
			for (const format of formats) {
				if (!hashes.has(await file.hash(format))) continue
				await chmod(this.pathOf(path), (file.mode & 0o777) | OWNER_CAN_WRITE)
				break
			}
		}
	}

	/** Resolves once every change so far is on disk, with its record. */
	async flush(): Promise<void> {
		// A change can be queued while an earlier one runs, as when a share ends during a shutdown.
		for (let queue: Promise<unknown> | undefined; queue !== this.queue; ) {
			queue = this.queue
			await queue
		}
		await (await this.record).flush()
	}

	private async bringUpToDate(record: FolderRecord, name: string): Promise<void> {
		const files = this.folders.get(name)?.files
		if (!files) return
		for (const path of record.entriesNow().keys())
			if (topFolderOf(path) === name && !files.has(path))
				await this.attempt(path, () => this.takeAway(record, path))
		for (const path of [...this.downloads.keys()])
			if (topFolderOf(path) === name && !files.has(path)) this.downloads.delete(path)

		const placed = new Map<string, string>()
		for (const [path, row] of files) {
			const twin = placed.get(foldName(path))
			placed.set(foldName(path), path)
			await this.attempt(path, async () => {
				// This disk can hold only one of two names that differ in case.
				const file = twin === undefined ? undefined : await identifyFile(this.pathOf(path))
				if (twin !== undefined && file !== undefined && file === (await identifyFile(this.pathOf(twin)))) {
					logger.warn({ path, twin }, 'Shared folder: this disk cannot hold both names')
					return
				}
				await this.put(record, path, row)
			})
		}
	}

	/** Makes one file the same as its row. Without the content of an S3 file, this starts its download. */
	private async put(record: FolderRecord, path: string, row: ArtifactData, downloaded?: Content): Promise<void> {
		// Outside a shared folder, a scan would send the file as this task's own.
		if (!this.folders.has(topFolderOf(path))) {
			this.downloads.delete(path)
			return
		}
		const file = this.pathOf(path)
		const hash = contentHashOf(row)
		const content = isStoredInS3(row) ? downloaded : { data: Buffer.from(row.content), hash }
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			if (!(await this.clearTheWay(path))) return
			const disk = await openFile(file)
			const entry = record.get(path)
			const isKnownVersion = disk !== undefined && entry?.version === disk.version
			const isNewest =
				disk !== undefined &&
				((isKnownVersion && entry.hash === hash) || (await disk.hash(hashFormatOf(hash))) === hash)
			if (isNewest) {
				if ((disk.mode & 0o222) !== 0) await chmod(file, READ_ONLY)
				const saved = { artifactId: row.id, hash, version: disk.version }
				if (!isKnownVersion || entry.hash !== hash || entry.artifactId !== row.id) record.set(path, saved)
				this.downloads.delete(path)
				return
			}
			if (content === undefined) {
				this.download(path, row, hash)
				return
			}

			const isOlderVersion = disk !== undefined && entry !== undefined && (await holdsRecorded(disk, entry))
			if (disk && !isOlderVersion && !(await this.keepInTrash(path))) return
			if (!disk && entry && !this.undone.has(path)) this.undone.set(path, { path })
			await mkdir(dirname(file), { recursive: true })
			const written = await replaceFile({
				path: file,
				content: content.data,
				expected: isOlderVersion ? disk : undefined,
				temporaryFolder: this.paths.temporaryFolder,
				mode: READ_ONLY,
			})
			if (written === undefined) continue // the file changed in the meantime, so look again
			// The row's hash, because that is what the next look compares with.
			record.set(path, { artifactId: row.id, hash, version: written })
			this.downloads.delete(path)
			logger.info({ path, sourceTaskArtifactId: row.id }, 'Shared folder: wrote a file')
			return
		}
		throw new Error(`${path} kept changing while its original was written`)
	}

	/** The source doesn't have this file any more, or this host may not read it any more. */
	private async takeAway(record: FolderRecord, path: string): Promise<void> {
		this.downloads.delete(path)
		const entry = record.get(path)
		const isInPlace = (await this.findObstacle(path)) === undefined
		const disk = isInPlace ? await openFile(this.pathOf(path)) : undefined
		if (disk && entry) {
			if (await holdsRecorded(disk, entry)) await rm(this.pathOf(path), { force: true })
			else if (!(await this.keepInTrash(path, true))) return // stays recorded, so no scan sends it
		}
		record.delete(path)
		if (isInPlace) await removeEmptyFolders(this.paths.storagePath, path)
		logger.info({ path }, 'Shared folder: a file is no longer shared')
	}

	/** False when a link is on the way to the file or its place in the trash. Then the file stays, and the next look tries again. */
	private async keepInTrash(path: string, isGone = false): Promise<boolean> {
		const { storagePath } = this.paths
		if (!(await this.isClearOfLinks([path, `${ARTIFACT_TRASH_DIRECTORY}/${path}`]))) return false
		const target = await moveToTrash(storagePath, path)
		const stats = await lstat(target)
		if (stats.isFile() && (stats.mode & OWNER_CAN_WRITE) === 0) await chmod(target, stats.mode | OWNER_CAN_WRITE)
		const trashed = relativeTrashPath(storagePath, target)
		this.undone.set(path, isGone ? { path, trashed, isGone } : { path, trashed })
		logger.warn({ path, trashed }, 'Shared folder: kept what an agent changed in the trash')
		return true
	}

	/** Whether no folder on the way to these paths is a link, which an agent can make. Moving through one would leave the task's folder. */
	private async isClearOfLinks(paths: readonly string[]): Promise<boolean> {
		for (const path of paths) {
			const link = await findLink(this.paths.storagePath, path)
			if (link === undefined) continue
			logger.warn({ path, link }, 'Shared folder: left a file alone because a link is on its way')
			return false
		}
		return true
	}

	/**
	 * A link or a file where a folder belongs, or a link or a folder where a file belongs. Writing
	 * through a link would change files outside the task's folder.
	 */
	private async findObstacle(path: string): Promise<string | undefined> {
		const names = path.split('/')
		for (let depth = 1; depth <= names.length; depth++) {
			const part = names.slice(0, depth).join('/')
			const stats = await lstat(this.pathOf(part)).catch((error: unknown) => {
				if (isMissing(error)) return undefined
				throw error
			})
			if (!stats) return undefined
			if (depth === names.length ? !stats.isFile() : !stats.isDirectory()) return part
		}
		return undefined
	}

	/** False when something is in the way that can't go to the trash. */
	private async clearTheWay(path: string): Promise<boolean> {
		const obstacle = await this.findObstacle(path)
		return obstacle === undefined || this.keepInTrash(obstacle)
	}

	/** Puts back this task's own files that an agent moved into a shared folder since the last report. */
	private async moveBack(
		record: FolderRecord,
		vanished: ReadonlyMap<string, FolderRecordEntry>,
	): Promise<{ from: string; to: string }[]> {
		if (vanished.size === 0) return []
		const candidates = new Set<string>()
		for (const [path, version] of await this.findLocalOnly(record))
			if (this.localOnly.get(path) !== version) candidates.add(path)
		for (const [path, entry] of record.entriesNow()) {
			if ((await this.findObstacle(path)) !== undefined) continue
			const disk = await openFile(this.pathOf(path))
			if (disk && !(await holdsRecorded(disk, entry))) candidates.add(path)
		}
		const movedBack: { from: string; to: string }[] = []
		for (const [to, { hash }] of vanished) {
			const sameContent: string[] = []
			for (const path of candidates)
				if ((await (await openFile(this.pathOf(path)))?.hash(hashFormatOf(hash))) === hash)
					sameContent.push(path)
			const from = sameContent.find((path) => basename(path) === basename(to)) ?? sameContent[0]
			if (from === undefined || (await identifyFile(this.pathOf(to))) !== undefined) continue
			if (!(await this.isClearOfLinks([from, to]))) continue
			await moveFile(this.pathOf(from), this.pathOf(to))
			candidates.delete(from)
			await removeEmptyFolders(this.paths.storagePath, from)
			movedBack.push({ from, to })
			logger.info({ from, to }, 'Shared folder: moved a file of this task back')
		}
		return movedBack
	}

	/** Files in shared folders that aren't the source's, with their version. */
	private async findLocalOnly(record: FolderRecord): Promise<Map<string, string>> {
		const found = new Map<string, string>()
		const spellings = new Map([...record.entriesNow().keys()].map((path) => [foldName(path), path]))
		const entries = await readdir(this.paths.storagePath, { withFileTypes: true }).catch((error: unknown) => {
			if (isMissing(error)) return []
			throw error
		})
		for (const entry of entries) {
			if (!entry.isDirectory() || !this.contains(entry.name)) continue
			// The scan tells the agent about a folder that can't be read. The rest of the report still counts.
			const names = await listFolder(this.pathOf(entry.name), () => {})
			for (const [name, { isFile }] of names) {
				const path = `${entry.name}/${name}`
				if (!isFile || !isSyncableSubpath(path) || record.get(path)) continue
				const other = spellings.get(foldName(path))
				const file = await identifyFile(this.pathOf(path))
				if (other !== undefined && file === (await identifyFile(this.pathOf(other)))) continue
				const disk = await openFile(this.pathOf(path))
				if (disk) found.set(path, disk.version)
			}
		}
		return found
	}

	private download(path: string, row: ArtifactData, hash: string): void {
		const current = this.downloads.get(path)
		if (current?.row.id === row.id && current.hash === hash) return
		const download: Download = { row, hash, isRunning: false }
		this.downloads.set(path, download)
		this.start(path, download, DOWNLOAD_TRIES)
	}

	/** Downloads run outside the queue, so nothing waits for one. */
	private start(path: string, download: Download, tries: number): void {
		const arrival = this.fetch(path, download, tries).catch((error: unknown) => this.reportFailure(path, error))
		this.arriving.add(arrival)
		void arrival.then(() => this.arriving.delete(arrival))
	}

	private async fetch(path: string, download: Download, tries: number): Promise<void> {
		const { row, hash } = download
		const isStillWanted = () => this.downloads.get(path) === download
		download.isRunning = true
		let downloaded: string | undefined
		try {
			const result = await downloadFile({
				getUrl: () => this.getDownloadUrl(row),
				sha256: hashFormatOf(hash) === 'bytes' ? hash : undefined,
				folder: this.paths.temporaryFolder,
				tries,
				isStillWanted,
				onFailedTry: (error, attempt) =>
					logger.warn({ err: error, path, artifactId: row.id, attempt }, 'Shared folder: download failed'),
				timing: this.downloadTiming,
			})
			if (!result) return
			downloaded = result.path
			await this.inTurn(async (record) => {
				if (isStillWanted()) await this.put(record, path, row, { data: result.path, hash })
			})
		} finally {
			download.isRunning = false
			if (downloaded) await rm(downloaded, { force: true })
		}
	}

	/** One file that can't be written doesn't keep the others from the disk. The next scan tries it again. */
	private async attempt(path: string, change: () => Promise<void>): Promise<void> {
		await change().catch((error: unknown) => this.reportFailure(path, error))
	}

	private reportFailure(path: string, error: unknown): void {
		const cause = error instanceof ArtifactDownloadError ? error.cause : error
		logger.error({ err: cause, path }, 'Shared folder: could not bring a file up to date')
		Sentry.captureException(error, { tags: { error_type: 'shared_folder' }, extra: { path } })
	}

	private refreshNames(): void {
		const names = new Set([...this.folders.keys()].map(foldName))
		for (const path of this.loadedRecord?.entriesNow().keys() ?? []) names.add(foldName(topFolderOf(path)))
		this.names = names
	}

	/**
	 * Keeps the list of shared folders at the folder's root, for the session plugins, which send what
	 * they find there. Each change runs it first, so a plugin never finds a shared file whose folder
	 * isn't listed. Without folders there is no list.
	 */
	private async writeList(): Promise<void> {
		const folders = [...this.names].sort()
		const text = folders.length > 0 ? `${JSON.stringify({ folders })}\n` : ''
		const { storagePath, temporaryFolder } = this.paths
		const path = join(storagePath, SHARED_FOLDERS_FILE)
		try {
			// Also written again when something removed or changed it, as an agent can. A plugin would send
			// the files of a folder that the list leaves out as this task's own.
			if (text === this.listed && (text === '' || (await this.isListed(path, text)))) return
			if (text === '') {
				await rm(path, { force: true })
			} else {
				const temporary = join(temporaryFolder, crypto.randomUUID())
				await Promise.all([
					mkdir(temporaryFolder, { recursive: true }),
					mkdir(storagePath, { recursive: true }),
				])
				try {
					await writeFile(temporary, text)
					await rename(temporary, path)
				} finally {
					await rm(temporary, { force: true })
				}
			}
			this.listed = text
		} catch (error) {
			logger.warn({ err: error, path }, 'Shared folder: could not update the list of shared folders')
		}
	}

	/** Only a plain file of the right size is read, so a pipe or a link an agent put there can't hold this up. */
	private async isListed(path: string, text: string): Promise<boolean> {
		const stats = await lstat(path).catch(() => undefined)
		if (!stats?.isFile() || stats.size !== Buffer.byteLength(text)) return false
		return (await readFile(path, 'utf8').catch(() => undefined)) === text
	}

	private inTurn<Result>(change: (record: FolderRecord) => Promise<Result>): Promise<Result> {
		const run = async () => {
			const record = await this.record
			await this.writeList()
			return change(record)
		}
		const next = this.queue.then(run, run)
		this.queue = next.catch(() => undefined)
		return next
	}

	private pathOf(path: string): string {
		return join(this.paths.storagePath, ...path.split('/'))
	}
}

const topFolderOf = (path: string): string => path.split('/', 1)[0] ?? ''

/** The source's rows by their path in this task. Leaves out whatever can't be a file in the folder. */
function filesFrom(
	{ name, sourcePath }: SharedFolder,
	rows: readonly ArtifactData[],
	storagePath: string,
): Map<string, ArtifactData> {
	const prefix = `${sourcePath}/`
	const files = new Map<string, ArtifactData>()
	for (const row of rows) {
		if (row.is_deleted || !row.file_name.startsWith(prefix)) continue
		const path = row.file_name.slice(prefix.length)
		if (path.endsWith('/') || !validateArtifactWritePath(path, join(storagePath, name)).valid) {
			logger.warn({ name, fileName: row.file_name }, 'Shared folder: ignored a path that leaves the folder')
			continue
		}
		files.set(`${name}/${path}`, row)
	}
	// `notes` can't be a file here while there is a `notes/a.md`.
	for (const path of [...files.keys()])
		for (let folder = dirname(path); folder !== '.'; folder = dirname(folder)) files.delete(folder)
	return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)))
}
