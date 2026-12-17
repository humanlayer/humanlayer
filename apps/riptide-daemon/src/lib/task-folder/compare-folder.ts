// Looks at a task folder on disk and compares it with the record. This only reads. A path counts as
// vanished only when the whole folder could be listed and the disk says there is no such file.

import { join } from 'node:path'

import { foldName } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { isSyncableSubpath, MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'

import { type ChangedFile, diffFolder, type FolderDiff } from './diff-folder'
import { type FileOnDisk, hashFormatOf, identifyFile, listFolder, openFile } from './files'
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
	/** The version of every file that was there, as its mtime and size. */
	readonly versions: ReadonlyMap<string, string>
}

export async function holdsRecorded(disk: FileOnDisk, entry: FolderRecordEntry): Promise<boolean> {
	return disk.mtimeSize === entry.mtimeSize || (await disk.hash(hashFormatOf(entry.hash))) === entry.hash
}

/** Rejects if any part of the folder can't be read. */
export async function compareFolder(input: {
	readonly folder: string
	readonly recorded: ReadonlyMap<string, FolderRecordEntry>
	/** Names that are in use outside the folder, under the older `rpi/` path. */
	readonly elsewhere: ReadonlySet<string>
	/** Whether a path is in a folder of another task. Nothing in there is compared. */
	readonly isShared?: (path: string) => boolean
}): Promise<FolderComparison> {
	const { folder, elsewhere, isShared = () => false } = input
	const recorded = new Map([...input.recorded].filter(([path]) => !isShared(path)))
	const listed = new Map([...(await listFolder(folder))].filter(([name]) => !isShared(name)))
	const pathOf = (name: string) => join(folder, ...name.split('/'))
	const { vanished, unclear, recordedNames, renamedFrom } = await findVanished({
		recorded,
		unrecorded: new Map(
			[...listed.keys()].filter((name) => !recorded.has(name)).map((name) => [foldName(name), name]),
		),
		notListed: [...recorded.keys()].filter((path) => !listed.has(path) && !elsewhere.has(path)),
		fileAt: (name) => identifyFile(pathOf(name)),
	})

	const scan = new Map<string, ChangedFile | 'unchanged'>()
	for (const path of recorded.keys()) if (!vanished.has(path)) scan.set(path, 'unchanged')
	const formats = [...new Set([...recorded.values()].map((entry) => hashFormatOf(entry.hash)))]
	const versions = new Map<string, string>()
	for (const [name, { isFile }] of listed) {
		const path = recordedNames.get(name) ?? name
		if (!isFile || !isSyncableSubpath(path)) continue
		const disk = await openFile(pathOf(path))
		if (!disk) continue
		versions.set(path, disk.mtimeSize)
		const entry = recorded.get(path)
		if (entry && (await holdsRecorded(disk, entry))) continue
		// When nothing vanished, only recorded files that took each other's names can have moved.
		const canBeMoved = entry !== undefined || vanished.size > 0
		const readable = formats.filter((format) => format === 'bytes' || disk.size <= MAX_ARTIFACT_TEXT_BYTES)
		const hashes = canBeMoved ? await Promise.all(readable.map((format) => disk.hash(format))) : []
		scan.set(path, { hashes, renamedFrom: renamedFrom.get(path) })
	}
	return { diff: diffFolder(recorded, scan), vanished, unclear, recordedNames, versions }
}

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
