import { describe, expect, test } from 'vitest'

import { diffFolder, type FolderDiff } from '@/lib/task-folder/diff-folder'

type Files = Record<string, string>

/** Compares what was recorded with what is on disk, both as `{ path: content }`. The artifact at `a.md` is `A:a.md`. */
function diff(recorded: Files, onDisk: Files, details: { bytesMissing?: string[]; renamed?: Files; ids?: Files } = {}) {
	const record = new Map(
		Object.entries(recorded).map(([path, hash]) => [
			path,
			{
				artifactId: details.ids?.[path] ?? `A:${path}`,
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

test('nothing happened', () => {
	expect(diff({ 'a.md': '1' }, { 'a.md': '1' })).toEqual({ moves: [], deletes: [], uploads: [] })
})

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

describe('several files with the same content', () => {
	test('the same base name comes first', () => {
		const result = diff({ 'a.md': '', 'b.md': '' }, { 'x/b.md': '', 'x/a.md': '' })
		expect(moves(result)).toEqual(['a.md -> x/a.md', 'b.md -> x/b.md'])
	})

	test('a file with the same base name is not given away to one that comes earlier', () => {
		const result = diff({ 'a.md': '', 'z.md': '' }, { 'x/z.md': '', 'y.md': '' })
		expect(moves(result)).toEqual(['a.md -> y.md', 'z.md -> x/z.md'])
	})

	test('then they go in path order, and the rest are deleted or uploaded', () => {
		const fewer = diff({ 'a.md': '', 'b.md': '', 'c.md': '' }, { '2.md': '', '1.md': '' })
		expect([moves(fewer), deletes(fewer)]).toEqual([['a.md -> 1.md', 'b.md -> 2.md'], ['c.md']])

		const more = diff({ 'a.md': '' }, { '2.md': '', '1.md': '' })
		expect([moves(more), more.uploads]).toEqual([['a.md -> 1.md'], ['2.md']])
	})
})

test('a file that was moved and edited in one command is a new file', () => {
	const result = diff({ 'a.md': '1' }, { 'b.md': '2' })
	expect(result).toMatchObject({ moves: [], deletes: [{ path: 'a.md' }], uploads: ['b.md'] })
})

test('onto a name that is taken, only the moved file moves', () => {
	const result = diff({ 'a.md': '1', 'b.md': '2' }, { 'b.md': '1' })
	expect([moves(result), deletes(result), result.uploads]).toEqual([['a.md -> b.md'], [], []])
})

test('a copy leaves the original where it is, even if that is edited next', () => {
	expect(diff({ 'a.md': '1' }, { 'a.md': '1', 'b.md': '1' })).toMatchObject({ moves: [], uploads: ['b.md'] })
	expect(diff({ 'a.md': '1' }, { 'a.md': '2', 'b.md': '1' })).toMatchObject({
		moves: [],
		deletes: [],
		uploads: ['a.md', 'b.md'],
	})
})

describe('files that take the names of others', () => {
	test('two that swap', () => {
		const result = diff({ 'a.md': '1', 'b.md': '2' }, { 'a.md': '2', 'b.md': '1' })
		expect([moves(result), deletes(result), result.uploads]).toEqual([['a.md -> b.md', 'b.md -> a.md'], [], []])
	})

	test('three in a circle', () => {
		const result = diff({ a: '1', b: '2', c: '3' }, { a: '3', b: '1', c: '2' })
		expect(moves(result)).toEqual(['a -> b', 'b -> c', 'c -> a'])
	})

	test('one after the other', () => {
		const result = diff({ 'a.md': '1', 'b.md': '2', 'c.md': '3' }, { 'b.md': '1', 'c.md': '2', 'd.md': '3' })
		expect([moves(result), deletes(result)]).toEqual([['a.md -> b.md', 'b.md -> c.md', 'c.md -> d.md'], []])
	})

	test('a file that was only copied over another did not move', () => {
		const result = diff({ 'a.md': '1', 'b.md': '2' }, { 'a.md': '3', 'b.md': '1' })
		expect([moves(result), result.uploads]).toEqual([[], ['a.md', 'b.md']])
	})
})

test('a moved folder', () => {
	const result = diff(
		{ 'mocks/a.html': '1', 'mocks/img/a.png': '2', 'plan.md': '3' },
		{ 'old/mocks/a.html': '1', 'old/mocks/img/a.png': '2', 'plan.md': '3' },
	)
	expect(moves(result)).toEqual(['mocks/a.html -> old/mocks/a.html', 'mocks/img/a.png -> old/mocks/img/a.png'])
	expect([deletes(result), result.uploads]).toEqual([[], []])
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

test('when one of two copies of an artifact goes, the artifact moves to the other', () => {
	const ids = { 'docs/a.md': 'same', 'a.md': 'same' }
	expect(diff({ 'a.md': '1', 'docs/a.md': '1' }, { 'a.md': '1' }, { ids })).toEqual({
		moves: [{ artifactId: 'same', from: 'docs/a.md', to: 'a.md' }],
		deletes: [],
		uploads: [],
	})
})
