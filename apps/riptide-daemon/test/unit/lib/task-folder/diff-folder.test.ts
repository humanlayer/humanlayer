import { expect, test } from 'vitest'

import { diffFolder, type FolderDiff } from '@/lib/task-folder/diff-folder'

type Files = Record<string, string>

/** Compares what was recorded with what is on disk, both as `{ path: content }`. The artifact at `a.md` is `A:a.md`. */
function diff(recorded: Files, onDisk: Files, details: { bytesMissing?: string[]; renamed?: Files } = {}) {
	const record = new Map(
		Object.entries(recorded).map(([path, hash]) => [
			path,
			{
				artifactId: `A:${path}`,
				hash,
				...(details.bytesMissing?.includes(path) ? { bytesMissing: true as const } : undefined),
			},
		]),
	)
	const scan = new Map(
		Object.entries(onDisk).map(([path, hash]) => [
			path,
			recorded[path] === hash
				? ('unchanged' as const)
				: { hashes: [hash, `${hash} as text`], renamedFrom: details.renamed?.[path] },
		]),
	)
	return diffFolder(record, scan)
}

const moves = ({ moves }: FolderDiff) => moves.map(({ from, to }) => `${from} -> ${to}`).sort()
const deletes = ({ deletes }: FolderDiff) => deletes.map((file) => file.path).sort()

test('a file whose content is at another path was moved, and keeps its artifact', () => {
	expect(diff({ 'a.md': '1' }, { 'docs/b.md': '1' })).toEqual({
		moves: [{ artifactId: 'A:a.md', from: 'a.md', to: 'docs/b.md' }],
		deletes: [],
		uploads: [],
	})
})

test('a file whose content is nowhere was deleted', () => {
	expect(diff({ 'a.md': '1', 'b.md': '2' }, { 'b.md': '2' })).toEqual({
		moves: [],
		deletes: [{ artifactId: 'A:a.md', path: 'a.md' }],
		uploads: [],
	})
})

test('new and edited files are uploaded', () => {
	const result = diff({ 'a.md': '1' }, { 'a.md': '2', 'b.md': '3' })
	expect(result).toEqual({ moves: [], deletes: [], uploads: ['a.md', 'b.md'] })
})

test('a file that was moved and edited in one command is a new file', () => {
	const result = diff({ 'a.md': '1' }, { 'b.md': '2' })
	expect(result).toMatchObject({ moves: [], deletes: [{ path: 'a.md' }], uploads: ['b.md'] })
})

test('two files that swap names both move', () => {
	const result = diff({ 'a.md': '1', 'b.md': '2' }, { 'a.md': '2', 'b.md': '1' })
	expect([moves(result), deletes(result), result.uploads]).toEqual([['a.md -> b.md', 'b.md -> a.md'], [], []])
})

test('onto a name that is taken, only the moved file moves', () => {
	const result = diff({ 'a.md': '1', 'b.md': '2' }, { 'b.md': '1' })
	expect([moves(result), deletes(result), result.uploads]).toEqual([['a.md -> b.md'], [], []])
})

test('a new case for the same file is a move, even with an edit', () => {
	const result = diff({ 'Notes.md': '1' }, { 'notes.md': '2' }, { renamed: { 'notes.md': 'Notes.md' } })
	expect([moves(result), deletes(result)]).toEqual([['Notes.md -> notes.md'], []])
})

test('a file that never reached the cloud can be moved, and is never a reason to delete', () => {
	const bytesMissing = ['shot.png']
	expect(moves(diff({ 'shot.png': '1' }, { 'a.png': '1' }, { bytesMissing }))).toEqual(['shot.png -> a.png'])
	expect(diff({ 'shot.png': '1' }, {}, { bytesMissing })).toEqual({ moves: [], deletes: [], uploads: [] })
})
