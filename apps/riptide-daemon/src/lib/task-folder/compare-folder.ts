// Looks at a task folder on disk and compares it with the record. This only reads. A path counts as
// vanished only when its folder could be listed and the disk says there is no such file.

import { join } from 'node:path'

import { foldName } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { isSyncableSubpath, MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'

import { type ChangedFile, diffFolder, type FolderDiff } from './diff-folder'
import { type FileOnDisk, hashFormatOf, identifyFile, isUnreadable, listFolder, openFile } from './files'
import type { FolderRecordEntry } from './folder-record'

/** What changed in the folder since the last scan. */
export interface FolderComparison {
	readonly diff: FolderDiff
	/** Recorded paths whose file is gone, with what the record said. */
	readonly vanished: ReadonlyMap<string, FolderRecordEntry>
	/** Recorded paths that nobody can be sure about, so nothing may be deleted for them. */
	readonly unclear: readonly string[]
	/** The recorded name of a file that the disk lists in another Unicode form. */
	readonly recordedNames: ReadonlyMap<string, string>
	/** The version of every file that was there. */
	readonly versions: ReadonlyMap<string, string>
	/** Files and folders that can't be read. A file that vanished elsewhere can be in one of them. */
	readonly unreadable: readonly string[]
}

/** The files that a scan finds, also under the older `rpi/` path. */
export interface NamesOnDisk {
	readonly names: ReadonlySet<string>
	/** Folders that can't be read. The task folder itself has an empty name. */
	readonly unreadable: readonly string[]
}

export const isIn = (folder: string, path: string) => folder === '' || path === folder || path.startsWith(`${folder}/`)

export async function holdsRecorded(disk: FileOnDisk, entry: FolderRecordEntry): Promise<boolean> {
	return disk.version === entry.version || (await disk.hash(hashFormatOf(entry.hash))) === entry.hash
}

export async function compareFolder(input: {
	readonly folder: string
	readonly recorded: ReadonlyMap<string, FolderRecordEntry>
	/** Names that are in use, which includes those outside the folder, under the older `rpi/` path. */
	readonly elsewhere: NamesOnDisk
	/** By the old path, where an agent said it moved a file. Such a file can have an edit too. */
	readonly named?: ReadonlyMap<string, string>
	/** Whether a path is in a folder of another task. Nothing in there is compared. */
	readonly isShared?: (path: string) => boolean
}): Promise<FolderComparison> {
	const { folder, elsewhere, named = new Map<string, string>(), isShared = () => false } = input
	const recorded = new Map([...input.recorded].filter(([path]) => !isShared(path)))
	const unreadable = new Set(elsewhere.unreadable.filter((name) => !isShared(name)))
	const all = await listFolder(folder, (name) => {
		if (!isShared(name)) unreadable.add(name)
	})
	const listed = new Map([...all].filter(([name]) => !isShared(name)))
	const isHidden = (path: string) => [...unreadable].some((name) => isIn(name, path))
	const pathOf = (name: string) => join(folder, ...name.split('/'))
	const { vanished, unclear, recordedNames, renamedFrom } = await findVanished({
		recorded,
		unrecorded: new Map(
			[...listed.keys()].filter((name) => !recorded.has(name)).map((name) => [foldName(name), name]),
		),
		notListed: [...recorded.keys()].filter(
			(path) => !listed.has(path) && !elsewhere.names.has(path) && !isHidden(path),
		),
		fileAt: (name) => identifyFile(pathOf(name)),
	})
	for (const [from, to] of named) if (vanished.has(from) && !renamedFrom.has(to)) renamedFrom.set(to, from)

	const scan = new Map<string, ChangedFile | 'unchanged'>()
	for (const path of recorded.keys()) if (!vanished.has(path)) scan.set(path, 'unchanged')
	const formats = [...new Set([...recorded.values()].map((entry) => hashFormatOf(entry.hash)))]
	const versions = new Map<string, string>()
	for (const [name, { isFile }] of listed) {
		const path = recordedNames.get(name) ?? name
		if (!isFile || !isSyncableSubpath(path)) continue
		const disk = await openFile(pathOf(path))
		if (!disk) continue
		versions.set(path, disk.version)
		const entry = recorded.get(path)
		try {
			if (entry && (await holdsRecorded(disk, entry))) continue
			// When nothing vanished, only recorded files that took each other's names can have moved.
			const canBeMoved = entry !== undefined || vanished.size > 0
			const readable = formats.filter((format) => format === 'bytes' || disk.size <= MAX_ARTIFACT_TEXT_BYTES)
			const hashes = canBeMoved ? await Promise.all(readable.map((format) => disk.hash(format))) : []
			scan.set(path, { hashes, renamedFrom: renamedFrom.get(path) })
		} catch (error) {
			if (!isUnreadable(error)) throw error
			unreadable.add(path)
		}
	}
	const diff = diffFolder(recorded, scan)
	return { diff, vanished, unclear, recordedNames, versions, unreadable: [...unreadable] }
}

/** The inode in a file's version (`mtime:size:ino:ctime`, the default) or in its identity (`dev:ino`, index 1). */
const inodeOf = (value: string | undefined, index = 2) => value?.split(':')[index] || undefined

async function findVanished(input: {
	readonly recorded: ReadonlyMap<string, FolderRecordEntry>
	/** Names on disk that the record doesn't have, by their folded name. */
	readonly unrecorded: ReadonlyMap<string, string>
	readonly notListed: readonly string[]
	readonly fileAt: (name: string) => Promise<string | undefined>
}) {
	const { recorded, unrecorded, notListed, fileAt } = input
	const vanished = new Map<string, FolderRecordEntry>()
	const recordedNames = new Map<string, string>()
	const renamedFrom = new Map<string, string>()
	for (const path of notListed) {
		const entry = recorded.get(path)
		if (!entry) continue
		const file = await fileAt(path)
		if (file === undefined) {
			vanished.set(path, entry)
			// A disk that tells cases apart lists only the new name. It is the same file if it has the recorded inode.
			const newCase = unrecorded.get(foldName(path))
			const inode = inodeOf(entry.version)
			if (newCase !== undefined && inode !== undefined && inodeOf(await fileAt(newCase), 1) === inode)
				renamedFrom.set(newCase, path)
			continue
		}
		// The disk finds the file but lists it under another name, or it is in a linked folder.
		const otherName = unrecorded.get(foldName(path))
		if (otherName === undefined || file !== (await fileAt(otherName))) continue
		if (otherName.normalize('NFC') === path.normalize('NFC')) {
			recordedNames.set(otherName, path)
		} else {
			vanished.set(path, entry)
			renamedFrom.set(otherName, path)
		}
	}

	// On such a disk, one file can stand for two artifacts. Then nobody knows which of them is gone.
	const sameName = new Map<string, number>()
	for (const path of recorded.keys()) sameName.set(foldName(path), (sameName.get(foldName(path)) ?? 0) + 1)
	const unclear = [...vanished.keys()].filter((path) => (sameName.get(foldName(path)) ?? 0) > 1)
	for (const path of unclear) vanished.delete(path)
	return { vanished, unclear, recordedNames, renamedFrom }
}
