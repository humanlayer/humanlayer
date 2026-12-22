// File operations that can't lose content. Everything that changes a task folder goes through these.

import { isUtf8 } from 'node:buffer'
import { constants, type Dirent } from 'node:fs'
import {
	access,
	chmod,
	copyFile,
	lstat,
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	rmdir,
	stat,
	unlink,
	writeFile,
} from 'node:fs/promises'
import { basename, dirname, join, parse, relative, sep } from 'node:path'

import { ohash, sha256File } from '@humanlayer/session-sdk-artifacts'

import { ARTIFACT_TRASH_DIRECTORY } from '@/lib/artifact-trash'

/** Text rows are hashed as text and S3 rows by their bytes. The two formats look different. */
export type HashFormat = 'text' | 'bytes'

export const hashFormatOf = (hash: string): HashFormat => (/^[0-9a-f]{64}$/.test(hash) ? 'bytes' : 'text')

/** The server's content_hash for a text artifact. */
export const hashText = ohash

export interface FileOnDisk {
	/**
	 * Its mtime, size, inode and ctime: which file this is, and whether something wrote to it. A program
	 * can set the mtime back, but not the ctime, which also changes with a rename or chmod. Taken before
	 * any read, so it can only be older than the content that was hashed.
	 */
	readonly version: string
	readonly size: number
	readonly mode: number
	hash(format: HashFormat): Promise<string>
}

export const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')

/** A file, read only when its hash is needed. Undefined when there is no file at the path. */
export async function openFile(path: string): Promise<FileOnDisk | undefined> {
	const stats = await stat(path, { bigint: true }).catch((error: unknown) => {
		if (isMissing(error)) return undefined
		throw error
	})
	if (!stats?.isFile()) return undefined
	const hashes = new Map<HashFormat, Promise<string>>()
	return {
		version: `${stats.mtimeNs}:${stats.size}:${stats.ino}:${stats.ctimeNs}`,
		size: Number(stats.size),
		mode: Number(stats.mode),
		hash(format) {
			const known = hashes.get(format)
			if (known) return known
			const hash = format === 'bytes' ? sha256File(path) : readFile(path, 'utf8').then(hashText)
			hashes.set(format, hash)
			return hash
		},
	}
}

/** Whether a file reads as text without losing any bytes. True when there is none. */
export async function isUtf8File(path: string): Promise<boolean> {
	return readFile(path).then(isUtf8, (error: unknown) => {
		if (isMissing(error)) return true
		throw error
	})
}

/**
 * Tells a folder from another one that was made at the same path later. Undefined when there is none.
 * Inode numbers are used again, so this includes when it was made.
 */
export async function identifyFolder(path: string): Promise<string | undefined> {
	const stats = await stat(path, { bigint: true }).catch((error: unknown) => {
		if (isMissing(error)) return undefined
		throw error
	})
	return stats?.isDirectory() ? `${stats.dev}:${stats.ino}:${stats.birthtimeNs}` : undefined
}

export const isUnreadable = (error: unknown) =>
	['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')

/** What is directly in a folder. Undefined when this host may not look into it, or at the files in it. */
export async function readFolder(path: string): Promise<Dirent[] | undefined> {
	try {
		await access(path, constants.R_OK | constants.X_OK)
		return await readdir(path, { withFileTypes: true })
	} catch (error) {
		if (isUnreadable(error)) return undefined
		throw error
	}
}

/**
 * Every name in a task folder outside its trash, and whether it is a plain file. A name that isn't in
 * the answer counts as gone, so this rejects for a subfolder that can't be read, unless the caller
 * wants to hear about those.
 */
export async function listFolder(
	folder: string,
	onUnreadable = (name: string): void => {
		throw new Error(`Could not read ${join(folder, name)}`)
	},
): Promise<Map<string, { isFile: boolean }>> {
	const names = new Map<string, { isFile: boolean }>()
	const list = async (subfolder: string): Promise<void> => {
		const entries = await readFolder(join(folder, subfolder))
		if (!entries) onUnreadable(subfolder)
		for (const entry of entries ?? []) {
			const name = subfolder ? `${subfolder}/${entry.name}` : entry.name
			if (name === ARTIFACT_TRASH_DIRECTORY) continue
			if (entry.isDirectory()) await list(name)
			else names.set(name, { isFile: entry.isFile() })
		}
	}
	await list('')
	return names
}

/** Which file is at a path, even if the path spells its name differently. Undefined only when there is none. */
export async function identifyFile(path: string): Promise<string | undefined> {
	const stats = await lstat(path, { bigint: true }).catch((error: unknown) => {
		if (isMissing(error)) return undefined
		throw error
	})
	return stats && `${stats.dev}:${stats.ino}`
}

/**
 * What a folder or file that can't be read may hold, as far as its own inode tells. Anything that puts
 * a file in it, or in a folder inside it, changes the answer, and so does a chmod. Undefined when that
 * tells too little: when there is no such thing to look at, or when this host can still open it, as a
 * folder it can enter but not list, whose subfolders can get files without a change to the folder itself.
 */
export async function identifyUnreadable(path: string): Promise<string | undefined> {
	const stats = await stat(path, { bigint: true }).catch(() => undefined)
	if (!stats) return undefined
	const canOpen = await access(path, stats.isDirectory() ? constants.X_OK : constants.R_OK).then(
		() => true,
		() => false,
	)
	return canOpen ? undefined : `${stats.dev}:${stats.ino}:${stats.birthtimeNs}:${stats.mtimeNs}:${stats.ctimeNs}`
}

const withoutCtime = (version: string) => version.slice(0, version.lastIndexOf(':'))

/** Renames, or copies when the two paths are on different volumes. Replaces whatever is at the target. */
export async function moveFile(source: string, target: string): Promise<void> {
	await mkdir(dirname(target), { recursive: true })
	try {
		await rename(source, target)
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
		await copyFile(source, target)
		await unlink(source)
	}
}

/**
 * Replaces a file in one step, if the file there is still the one the caller looked at. Returns the
 * new file's version, or undefined when something else changed the file first.
 */
export async function replaceFile(input: {
	readonly path: string
	/** The bytes, or the path of a complete file that holds them. That file stays if nothing is replaced. */
	readonly content: Uint8Array | string
	readonly expected: FileOnDisk | undefined
	/** On the same volume as the path, and outside the folder that scans upload from. */
	readonly temporaryFolder: string
	/** Who can read and write the new file. Without it, the file keeps the mode that the old one had. */
	readonly mode?: number
}): Promise<string | undefined> {
	const { path, content, expected, temporaryFolder, mode = expected && expected.mode & 0o777 } = input
	const temporary = typeof content === 'string' ? content : join(temporaryFolder, crypto.randomUUID())
	try {
		if (typeof content !== 'string') {
			await mkdir(temporaryFolder, { recursive: true })
			await writeFile(temporary, content)
		}
		if (mode !== undefined) await chmod(temporary, mode)
		const written = await openFile(temporary)
		if ((await openFile(path))?.version !== expected?.version) return undefined
		await moveFile(temporary, path)
		// A rename changes only the ctime, so the file is the one written if all else matches. A copy between
		// volumes is a new file, and the next scan hashes it once.
		const moved = await openFile(path)
		return written && moved && withoutCtime(moved.version) === withoutCtime(written.version) ? moved.version : ''
	} finally {
		if (temporary !== content) await rm(temporary, { force: true })
	}
}

/** `a.md`, then `a (2).md`, and so on. */
function* trashPathsFor(folder: string, name: string): Generator<string> {
	const path = join(folder, ARTIFACT_TRASH_DIRECTORY, ...name.split('/'))
	yield path
	const { dir, name: stem, ext } = parse(path)
	for (let copy = 2; ; copy++) yield join(dir, `${stem} (${copy})${ext}`)
}

/**
 * Removes `name`'s folder and the folders above it while they are empty, up to the task folder itself, so a
 * folder whose files were all deleted doesn't stay behind as an empty one.
 */
export async function removeEmptyFolders(folder: string, name: string): Promise<void> {
	for (let path = dirname(name); path !== '.'; path = dirname(path)) {
		const isRemoved = await rmdir(join(folder, ...path.split('/'))).then(
			() => true,
			() => false, // something is still in it
		)
		if (!isRemoved) return
	}
}

/** A path that `moveToTrash` returned, as an agent names it: `.trash/plan.md`. */
export const relativeTrashPath = (folder: string, trashed: string): string =>
	relative(folder, trashed).split(sep).join('/')

async function haveSameContent(one: string, other: string): Promise<boolean> {
	const [a, b] = await Promise.all([openFile(one), openFile(other)])
	return a !== undefined && b !== undefined && (await a.hash('bytes')) === (await b.hash('bytes'))
}

/**
 * Moves a file to the folder's `.trash/`, keeping its folders. A different file that is already in
 * the trash under that name stays, and this one gets a numbered name. Rejects when a link would take it
 * out of the folder.
 */
export async function moveToTrash(
	folder: string,
	name: string,
	source = join(folder, ...name.split('/')),
): Promise<string> {
	const link = await findLink(folder, `${ARTIFACT_TRASH_DIRECTORY}/${name}`)
	if (link !== undefined) throw new Error(`Could not move ${name} to the trash, because ${link} is a link`)
	for (const target of trashPathsFor(folder, name)) {
		const taken = await lstat(target).then(
			() => true,
			(error: unknown) => {
				if (isMissing(error)) return false
				throw error
			},
		)
		if (taken && !(await haveSameContent(source, target))) continue
		await moveFile(source, target)
		return target
	}
	throw new Error('unreachable: trash names never run out')
}

/** Removes copies of a name from the trash that hold exactly this content, and no bytes that its text hash can't tell. */
export async function removeTrashCopies(folder: string, name: string, hash: string): Promise<void> {
	const [first] = trashPathsFor(folder, name)
	if (first === undefined) return
	const { dir, name: stem, ext } = parse(first)
	const siblings = await readdir(dir).catch((error: unknown) => {
		if (isMissing(error)) return []
		throw error
	})
	for (const sibling of siblings) {
		const numbered =
			sibling.startsWith(`${stem} (`) &&
			sibling.endsWith(`)${ext}`) &&
			/^\d+$/.test(sibling.slice(stem.length + 2, -(ext.length + 1)))
		if (sibling !== basename(first) && !numbered) continue
		const copy = await openFile(join(dir, sibling))
		if ((await copy?.hash(hashFormatOf(hash))) !== hash) continue
		if (hashFormatOf(hash) === 'text' && !(await isUtf8File(join(dir, sibling)))) continue
		await unlink(join(dir, sibling))
	}
}

/**
 * Moves every file of a plain folder into a task folder. The moved file wins its path, and a
 * different file that was there goes to the trash. A link moves as it is, and nothing is taken from
 * where it leads: a recursive readdir follows links to folders under Bun, so each folder is read by itself.
 * A file whose folder is a link in the task folder goes to the trash instead of through the link.
 */
export function moveFolderInto(source: string, folder: string): Promise<void> {
	return moveSubfolderInto(source, folder, '')
}

async function moveSubfolderInto(source: string, folder: string, subfolder: string): Promise<void> {
	for (const entry of await readdir(join(source, ...subfolder.split('/')), { withFileTypes: true })) {
		const name = subfolder ? `${subfolder}/${entry.name}` : entry.name
		if (entry.isDirectory()) {
			await moveSubfolderInto(source, folder, name)
			continue
		}
		const path = join(source, ...name.split('/'))
		const target = join(folder, ...name.split('/'))
		const isThroughLink = (await findLink(folder, name)) !== undefined
		if (entry.isSymbolicLink()) {
			if (isThroughLink) continue
			// A link isn't content. One that can't simply be renamed, or whose name is taken, goes with the folder.
			if ((await identifyFile(target)) !== undefined) continue
			await mkdir(dirname(target), { recursive: true })
			await rename(path, target).catch(() => undefined)
			continue
		}
		if (isThroughLink) {
			await moveToTrash(folder, name, path)
			continue
		}
		if ((await openFile(target)) && !(await haveSameContent(path, target))) await moveToTrash(folder, name)
		await moveFile(path, target)
	}
}

/** The first folder above `path` in `folder` that is a link. An agent can make one, and anything done through it leaves the folder. */
export async function findLink(folder: string, path: string): Promise<string | undefined> {
	const folders = path.split('/').slice(0, -1)
	for (let depth = 1; depth <= folders.length; depth++) {
		const name = folders.slice(0, depth).join('/')
		const stats = await lstat(join(folder, ...name.split('/'))).catch((error: unknown) => {
			if (isMissing(error)) return undefined
			throw error
		})
		if (!stats) return undefined // nothing below it exists either
		if (stats.isSymbolicLink()) return name
	}
	return undefined
}
