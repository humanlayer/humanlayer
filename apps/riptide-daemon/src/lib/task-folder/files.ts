// File operations that can't lose content. Everything that changes a task folder goes through these.

import { createHash } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, parse, relative, sep } from 'node:path'

import { ohash } from '@humanlayer/session-sdk-artifacts'

import { ARTIFACT_TRASH_DIRECTORY } from '@/lib/artifact-trash'

/** Text rows are hashed as text and S3 rows by their bytes. The two formats look different. */
export type HashFormat = 'text' | 'bytes'

export const hashFormatOf = (hash: string): HashFormat => (/^[0-9a-f]{64}$/.test(hash) ? 'bytes' : 'text')

/** The server's content_hash for a text artifact. */
export const hashText = ohash

export function hashBytes(bytes: Uint8Array, format: HashFormat): string {
	return format === 'bytes'
		? createHash('sha256').update(bytes).digest('hex')
		: hashText(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8'))
}

export interface FileOnDisk {
	/** Taken before any read, so it can only be older than the content that was hashed. */
	readonly mtimeSize: string
	readonly mode: number
	hash(format: HashFormat): Promise<string>
}

const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')

/** A file, read only when its hash is needed. Undefined when there is no file at the path. */
export async function openFile(path: string): Promise<FileOnDisk | undefined> {
	const stats = await stat(path).catch((error: unknown) => {
		if (isMissing(error)) return undefined
		throw error
	})
	if (!stats?.isFile()) return undefined
	let bytes: Promise<Buffer> | undefined
	return {
		mtimeSize: `${stats.mtimeMs}:${stats.size}`,
		mode: stats.mode,
		async hash(format) {
			bytes ??= readFile(path)
			return hashBytes(await bytes, format)
		},
	}
}

/** Renames, or copies when the two paths are on different volumes. Replaces whatever is at the target. */
async function moveFile(source: string, target: string): Promise<void> {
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
 * new file's mtimeSize, or undefined when something else changed the file first.
 */
export async function replaceFile(input: {
	readonly path: string
	readonly bytes: Uint8Array
	readonly expected: FileOnDisk | undefined
	/** On the same volume as the path, and outside the folder that scans upload from. */
	readonly temporaryFolder: string
}): Promise<string | undefined> {
	const { path, bytes, expected, temporaryFolder } = input
	await mkdir(temporaryFolder, { recursive: true })
	const temporary = join(temporaryFolder, crypto.randomUUID())
	try {
		await writeFile(temporary, bytes)
		if (expected) await chmod(temporary, expected.mode & 0o777)
		const written = await openFile(temporary)
		if ((await openFile(path))?.mtimeSize !== expected?.mtimeSize) return undefined
		await moveFile(temporary, path)
		return written?.mtimeSize ?? ''
	} finally {
		await rm(temporary, { force: true })
	}
}

/** `a.md`, then `a (2).md`, and so on. */
function* trashPathsFor(folder: string, name: string): Generator<string> {
	const path = join(folder, ARTIFACT_TRASH_DIRECTORY, ...name.split('/'))
	yield path
	const { dir, name: stem, ext } = parse(path)
	for (let copy = 2; ; copy++) yield join(dir, `${stem} (${copy})${ext}`)
}

async function haveSameContent(one: string, other: string): Promise<boolean> {
	const [a, b] = await Promise.all([openFile(one), openFile(other)])
	return a !== undefined && b !== undefined && (await a.hash('bytes')) === (await b.hash('bytes'))
}

/**
 * Moves a file to the folder's `.trash/`, keeping its folders. A different file that is already in
 * the trash under that name stays, and this one gets a numbered name.
 */
export async function moveToTrash(
	folder: string,
	name: string,
	source = join(folder, ...name.split('/')),
): Promise<string> {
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

/** Removes copies of a name from the trash that hold exactly this content. */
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
		if ((await copy?.hash(hashFormatOf(hash))) === hash) await unlink(join(dir, sibling))
	}
}

/**
 * Moves every file of a plain folder into a task folder. The moved file wins its path, and a
 * different file that was there goes to the trash.
 */
export async function moveFolderInto(source: string, folder: string): Promise<void> {
	const entries = await readdir(source, { recursive: true, withFileTypes: true })
	for (const entry of entries) {
		if (entry.isDirectory()) continue
		const path = join(entry.parentPath, entry.name)
		const name = relative(source, path).split(sep).join('/')
		const target = join(folder, name)
		if ((await openFile(target)) && !(await haveSameContent(path, target))) await moveToTrash(folder, name)
		await moveFile(path, target)
	}
}
