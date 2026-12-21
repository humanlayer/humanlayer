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
	test.each([
		['https://example.com/a.png'],
		['data:image/png;base64,AAAA'],
		['blob:https://app/1'],
		['//cdn.example.com/a.png'],
		['#results'],
		['mailto:someone@example.com'],
	])('leaves %s to the browser', (path) => {
		expect(documentPath(path, doc)).toEqual({ kind: 'url' })
	})

	test.each([['/tmp/shot.png'], ['~/Desktop/shot.png'], ['file:///tmp/shot.png']])(
		'marks %s as a file on the host',
		(path) => {
			expect(documentPath(path, doc)).toEqual({ kind: 'host' })
		},
	)

	test('does not leave a file: address to the browser, which a page of the app cannot open', () => {
		expect(isBrowserAddress('file:///tmp/shot.png')).toBe(false)
		expect(isBrowserAddress('https://example.com/a.png')).toBe(true)
	})

	test('tries the document folder, then the task root', () => {
		expect(documentPath('screenshots/a.png', doc)).toEqual({
			kind: 'task',
			taskId: TASK,
			names: ['notes/screenshots/a.png', 'screenshots/a.png'],
		})
	})

	test('tries the folders the document was moved away from before the root, newest first', () => {
		const moved = { ...doc, fileName: 'final/plan.md', formerNames: ['plan.md', 'drafts/plan.md'] }
		expect(documentPath('a.png', moved)).toEqual({
			kind: 'task',
			taskId: TASK,
			names: ['final/a.png', 'drafts/a.png', 'a.png'],
		})
	})

	test('reads ./ and ../ from the document folder', () => {
		expect(documentPath('./a.png', doc)).toMatchObject({ names: ['notes/a.png', 'a.png'] })
		expect(documentPath('../screenshots/a.png', doc)).toMatchObject({ names: ['screenshots/a.png'] })
	})

	test('decodes the path', () => {
		expect(documentPath('screenshots/my%20shot.png', { ...doc, fileName: 'plan.md' })).toMatchObject({
			names: ['screenshots/my shot.png'],
		})
	})

	test.each([
		['.humanlayer/tasks/login-page/screenshots/a.png'],
		['/Users/me/code/app/.humanlayer/tasks/login-page/screenshots/a.png'],
		[`~/.humanlayer/riptide/artifacts/${TASK}/screenshots/a.png`],
		['file:///Users/me/code/app/.humanlayer/tasks/login-page/screenshots/a.png'],
	])('reads %s from the root of the document task', (path) => {
		expect(documentPath(path, doc)).toEqual({ kind: 'task', taskId: TASK, names: ['screenshots/a.png'] })
	})

	test('keeps a path into another task in that task', () => {
		expect(documentPath('.humanlayer/tasks/signup/a.png', doc)).toEqual({
			kind: 'task',
			taskSlug: 'signup',
			names: ['a.png'],
		})
		expect(documentPath(`~/.humanlayer/riptide/artifacts/${OTHER}/a.png`, doc)).toEqual({
			kind: 'task',
			taskId: OTHER,
			names: ['a.png'],
		})
	})
})

describe('findDocumentFile', () => {
	const own = [
		row('root-shot', 'screenshots/a.png'),
		row('next-to-doc', 'notes/b.png'),
		row('root-b', 'b.png'),
		row('mock', 'mocks/page.html'),
	]

	test.each([
		['screenshots/a.png', 'root-shot'],
		['./screenshots/a.png', 'root-shot'],
		['../screenshots/a.png', 'root-shot'],
		['.humanlayer/tasks/login-page/screenshots/a.png', 'root-shot'],
		['/Users/me/app/.humanlayer/tasks/login-page/screenshots/a.png', 'root-shot'],
		[`~/.humanlayer/riptide/artifacts/${TASK}/screenshots/a.png`, 'root-shot'],
		['mocks/page.html', 'mock'],
	])('finds %s', (path, id) => {
		expect(resolve(path, sources(own))).toBe(id)
	})

	test('prefers the file next to the document over one at the root', () => {
		expect(resolve('b.png', sources(own))).toBe('next-to-doc')
		expect(resolve('b.png', sources(own), { ...doc, fileName: 'plan.md' })).toBe('root-b')
	})

	test('finds a file by a name it had before it was moved', () => {
		const moved = [row('moved', 'evidence/a.png', { former_names: ['screenshots/a.png'] })]
		expect(resolve('screenshots/a.png', sources(moved))).toBe('moved')
	})

	test('prefers a file that has the name now over one moved away from it', () => {
		const files = [row('moved', 'evidence/a.png', { former_names: ['a.png'], created_at: 2n }), row('now', 'a.png')]
		expect(resolve('a.png', sources(files), { ...doc, fileName: 'plan.md' })).toBe('now')
	})

	test('resolves a file in a shared folder to the source task artifact', () => {
		const original = row('source', 'screenshots/a.png', { task_id: OTHER })
		const shared = [row('source', 'design/a.png', { sharedFrom: original })]
		const target = documentPath('design/a.png', doc)
		if (target.kind !== 'task') throw new Error('expected a task path')
		expect(findDocumentFile(target, doc, sources([], shared))).toBe(original)
	})

	test('finds nothing in a shared folder the reader cannot open, since it has no artifacts', () => {
		expect(resolve('design/a.png', sources([], []))).toBeUndefined()
	})

	test('finds nothing for a file the task does not have', () => {
		expect(resolve('screenshots/gone.png', sources(own))).toBeUndefined()
		expect(resolve('../../outside.png', sources(own))).toBeUndefined()
	})

	test('looks in another task when the path names it', () => {
		const others = [row('signup-shot', 'a.png', { task_slug: 'signup' }), row('by-id', 'a.png', { task_id: OTHER })]
		expect(resolve('.humanlayer/tasks/signup/a.png', sources(own, [], others))).toBe('signup-shot')
		expect(resolve(`~/.humanlayer/riptide/artifacts/${OTHER}/a.png`, sources(own, [], others))).toBe('by-id')
		expect(resolve('.humanlayer/tasks/missing/a.png', sources(own, [], others))).toBeUndefined()
	})

	test('leaves web addresses and host files alone', () => {
		expect(resolve('https://example.com/a.png', sources(own))).toBe('url')
		expect(resolve('/tmp/a.png', sources(own))).toBe('host')
	})
})

describe('findDocumentPath', () => {
	const original = row('source', 'screenshots/a.png', { task_id: OTHER })
	const shared = [row('source', 'design/a.png', { sharedFrom: original, task_id: OTHER })]

	test('opens a file of a shared folder in the document task, as its file tree does', () => {
		expect(findDocumentPath('design/a.png', doc, sources([], shared))).toEqual({
			kind: 'task',
			artifact: original,
			taskId: TASK,
		})
	})

	test('opens a file that a path names in another task in that task', () => {
		const others = [row('by-id', 'a.png', { task_id: OTHER })]
		expect(
			findDocumentPath(`~/.humanlayer/riptide/artifacts/${OTHER}/a.png`, doc, sources([], [], others)),
		).toMatchObject({ artifact: { id: 'by-id' }, taskId: OTHER })
	})

	test('leaves a web address to the browser while the document loads', () => {
		expect(findDocumentPath('https://example.com/a.png', null, sources([]))).toEqual({ kind: 'url' })
		expect(findDocumentPath('#setup', null, sources([]))).toEqual({ kind: 'url' })
		expect(findDocumentPath('screenshots/a.png', null, sources([]))).toEqual({
			kind: 'task',
			artifact: undefined,
			taskId: undefined,
		})
	})
})
