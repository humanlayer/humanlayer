import { describe, expect, test } from 'vitest'

import {
	type DocumentFileSources,
	documentPath,
	findDocumentFile,
	findDocumentPath,
	isBrowserAddress,
	type TaskDocument,
} from './document-files'

interface Row {
	id: string
	file_name: string
	former_names?: string[] | null
	created_at?: bigint
	task_id?: string
	task_slug?: string
	sharedFrom?: Row
}

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002'
const doc: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'notes/plan.md', formerNames: null }

const row = (id: string, file_name: string, extra: Partial<Row> = {}): Row => ({ id, file_name, ...extra })

function sources(own: Row[], shared: Row[] = [], others: Row[] = []): DocumentFileSources<Row> {
	return {
		own,
		shared,
		ofTask: ({ taskId, taskSlug }) =>
			others.filter((other) => (taskId ? other.task_id === taskId : other.task_slug === taskSlug)),
	}
}

function resolve(path: string, files: DocumentFileSources<Row>, document = doc): string | undefined {
	const target = documentPath(path, document)
	if (target.kind !== 'task') return target.kind
	return findDocumentFile(target, document, files)?.id
}

describe('documentPath', () => {
	test('leaves web addresses to the browser and marks paths outside a task folder as on the host', () => {
		for (const path of ['https://example.com/a.png', '//cdn.example.com/a.png', '#results'])
			expect(documentPath(path, doc)).toEqual({ kind: 'url' })
		for (const path of ['/tmp/shot.png', '~/Desktop/shot.png', 'file:///tmp/shot.png'])
			expect(documentPath(path, doc)).toEqual({ kind: 'host' })
		expect(isBrowserAddress('file:///tmp/shot.png')).toBe(false)
	})

	test('tries the document folder, the folders it was moved away from, then the task root', () => {
		const moved = { ...doc, fileName: 'final/plan.md', formerNames: ['plan.md', 'drafts/plan.md'] }
		expect(documentPath('my%20shot.png', moved)).toEqual({
			kind: 'task',
			taskId: TASK,
			names: ['final/my shot.png', 'drafts/my shot.png', 'my shot.png'],
		})
		expect(documentPath('../screenshots/a.png', doc)).toMatchObject({ names: ['screenshots/a.png'] })
	})

	test.each([
		['.humanlayer/tasks/login-page/screenshots/a.png'],
		[`~/.humanlayer/riptide/artifacts/${TASK}/screenshots/a.png`],
	])('reads %s from the root of the document task', (path) => {
		expect(documentPath(path, doc)).toEqual({ kind: 'task', taskId: TASK, names: ['screenshots/a.png'] })
	})
})

describe('findDocumentFile', () => {
	const own = [row('root-shot', 'screenshots/a.png'), row('next-to-doc', 'notes/b.png'), row('root-b', 'b.png')]

	test('prefers the file next to the document over one at the root', () => {
		expect(resolve('b.png', sources(own))).toBe('next-to-doc')
		expect(resolve('b.png', sources(own), { ...doc, fileName: 'plan.md' })).toBe('root-b')
	})

	test('finds a moved file by its old name, unless another file has that name now', () => {
		const moved = row('moved', 'evidence/a.png', { former_names: ['a.png'], created_at: 2n })
		const top = { ...doc, fileName: 'plan.md' }
		expect(resolve('a.png', sources([moved]), top)).toBe('moved')
		expect(resolve('a.png', sources([moved, row('now', 'a.png')]), top)).toBe('now')
	})

	test('finds nothing outside the task folder', () => {
		expect(resolve('screenshots/gone.png', sources(own))).toBeUndefined()
		expect(resolve('../../outside.png', sources(own))).toBeUndefined()
		expect(resolve('../../../screenshots/a.png', sources(own))).toBeUndefined()
	})

	test('looks in another task only when the path names it', () => {
		const others = [row('signup-shot', 'a.png', { task_slug: 'signup' }), row('by-id', 'a.png', { task_id: OTHER })]
		expect(resolve('.humanlayer/tasks/signup/a.png', sources(own, [], others))).toBe('signup-shot')
		expect(resolve(`~/.humanlayer/riptide/artifacts/${OTHER}/a.png`, sources(own, [], others))).toBe('by-id')
		expect(resolve('.humanlayer/tasks/missing/a.png', sources(own, [], others))).toBeUndefined()
	})
})

describe('findDocumentPath', () => {
	test('opens a file of a shared folder as its source artifact, in the document task', () => {
		const original = row('source', 'screenshots/a.png', { task_id: OTHER })
		const shared = [row('source', 'design/a.png', { sharedFrom: original, task_id: OTHER })]
		expect(findDocumentPath('design/a.png', doc, sources([], shared))).toEqual({
			kind: 'task',
			artifact: original,
			taskId: TASK,
		})
		// Someone who cannot open the source task has no artifacts in the folder.
		expect(findDocumentPath('design/a.png', doc, sources([], []))).toMatchObject({ artifact: undefined })
	})
})
