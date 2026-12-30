// What an agent did to its task folder, worked out from the files alone: the record says what was
// there, and the scan says what is there now.

import { basename } from 'node:path/posix'

import type { FolderRecordEntry } from './folder-record'

/** A file that isn't what the record says, or that the record doesn't have. */
export interface ChangedFile {
	/** Its content, in every hash format that the record uses. */
	readonly hashes: readonly string[]
	/** The recorded name of this same file, when only the case of its letters changed. */
	readonly renamedFrom?: string
}

/** Everything that is in the folder now, by path. */
export type FolderScan = ReadonlyMap<string, ChangedFile | 'unchanged'>

export interface Move {
	readonly artifactId: string
	readonly from: string
	readonly to: string
}

export interface FolderDiff {
	/** Artifacts whose content is at another path now. A path can be in two, when files took each other's names. */
	readonly moves: readonly Move[]
	/** Artifacts whose file is gone. */
	readonly deletes: readonly { readonly artifactId: string; readonly path: string }[]
	/** Files with content to save under their own name. */
	readonly uploads: readonly string[]
}

type Record = ReadonlyMap<string, Pick<FolderRecordEntry, 'artifactId' | 'hash' | 'bytesMissing'>>

/**
 * A file that vanished moved to wherever its content is now. Of several such files, the one with the
 * same base name comes first, and then the first by path. If it took the place of another recorded
 * file, that one may have moved as well, so it is looked for too. If it isn't found, it keeps its name
 * and gets the new content.
 */
export function diffFolder(record: Record, scan: FolderScan): FolderDiff {
	const changed = new Map([...scan].filter((file): file is [string, ChangedFile] => file[1] !== 'unchanged'))
	const pathsWith = new Map<string, string[]>()
	const renamedTo = new Map<string, string>()
	for (const [path, file] of [...changed].sort(byPath)) {
		for (const hash of new Set(file.hashes)) add(pathsWith, hash, path)
		if (file.renamedFrom !== undefined) renamedTo.set(file.renamedFrom, path)
	}
	/** An out-of-date copy of a moved file counts as that file, so the record can have an artifact twice. */
	const copiesOf = new Map<string, string[]>()
	for (const [path, { artifactId }] of record) if (scan.has(path)) add(copiesOf, artifactId, path)

	const vanished = [...record.keys()].filter((path) => !scan.has(path)).sort()
	const moves: Move[] = []
	const taken = new Set<string>()
	const addMove = (from: string, to: string) => {
		const artifactId = record.get(from)?.artifactId
		if (artifactId === undefined) return
		moves.push({ artifactId, from, to })
		taken.add(to)
	}
	const contentNow = (from: string) => {
		const paths = pathsWith.get(record.get(from)?.hash ?? '') ?? []
		return paths.filter((path) => path !== from && !taken.has(path))
	}
	const rules: ((from: string) => string | undefined)[] = [
		(from) => renamedTo.get(from),
		(from) => copiesOf.get(record.get(from)?.artifactId ?? '')?.find((path) => path !== from && !taken.has(path)),
		(from) => contentNow(from).find((path) => basename(path) === basename(from)),
		(from) => contentNow(from)[0],
	]

	const unmatched = new Set(vanished)
	for (let sources = vanished; sources.length > 0; ) {
		const replaced: string[] = []
		for (const rule of rules) {
			for (const from of sources) {
				if (!unmatched.has(from)) continue
				const to = rule(from)
				if (to === undefined) continue
				addMove(from, to)
				unmatched.delete(from)
				const isOtherArtifact = record.has(to) && record.get(to)?.artifactId !== record.get(from)?.artifactId
				if (isOtherArtifact) replaced.push(to)
			}
		}
		for (const path of replaced) unmatched.add(path)
		sources = replaced.sort()
	}
	for (const [from, to] of findCircles(record, changed, contentNow)) addMove(from, to)

	const isVanished = new Set(vanished)
	return {
		moves,
		deletes: [...unmatched].flatMap((path) => {
			const entry = record.get(path)
			// With bytesMissing, the cloud never got this file, so it says nothing about the artifact there.
			return entry && isVanished.has(path) && !entry.bytesMissing ? [{ artifactId: entry.artifactId, path }] : []
		}),
		uploads: [...changed.keys()].filter((path) => !taken.has(path)).sort(),
	}
}

const byPath = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) => (a < b ? -1 : Number(a > b))

/** Files that took each other's names. Nothing vanished, so only their contents show it. */
function findCircles(
	record: Record,
	changed: ReadonlyMap<string, ChangedFile>,
	contentNow: (from: string) => string[],
): [string, string][] {
	const next = new Map<string, string>()
	const claimed = new Set<string>()
	for (const from of [...changed.keys()].filter((path) => record.has(path)).sort()) {
		const to = contentNow(from).find((path) => record.has(path) && !claimed.has(path))
		if (to === undefined) continue
		next.set(from, to)
		claimed.add(to)
	}
	return [...next].filter(([start]) => {
		const seen = new Set<string>()
		let path: string | undefined = start
		while (path !== undefined && !seen.has(path)) {
			seen.add(path)
			path = next.get(path)
		}
		return path === start
	})
}

function add(lists: Map<string, string[]>, key: string, path: string): void {
	const paths = lists.get(key)
	if (paths) paths.push(path)
	else lists.set(key, [path])
}
