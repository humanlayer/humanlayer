import { describe, expect, test } from 'vitest'

import {
	type DocumentFileSources,
	documentPath,
	findDocumentFile,
	findDocumentPath,
	type TaskDocument,
} from './document-files'

interface Row {
	id: string
	file_name: string
	former_names?: string[] | null
	created_at?: bigint
	task_id?: string
}

const TASK = 'aaaaaaaa-0000-4000-8000-000000000001'
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002'
const doc: TaskDocument = { taskId: TASK, taskSlug: 'login-page', fileName: 'notes/plan.md', formerNames: null }

const row = (id: string, file_name: string, extra: Partial<Row> = {}): Row => ({ id, file_name, ...extra })
const sources = (own: Row[], ofTask: Row[] = []): DocumentFileSources<Row> => ({ own, ofTask: () => ofTask })

describe('a link in a task document', () => {
	test('leaves web addresses to the browser and marks paths outside a task folder as on the host', () => {
		for (const path of ['https://example.com/a.png', '//cdn.example.com/a.png', '#results'])
			expect(documentPath(path, doc)).toEqual({ kind: 'url' })
		for (const path of ['/tmp/shot.png', '~/Desktop/shot.png', 'file:///tmp/shot.png'])
			expect(documentPath(path, doc)).toEqual({ kind: 'host' })
	})

	test('finds a moved file by its old name, and nothing outside the task folder', () => {
		const own = [row('moved', 'evidence/a.png', { former_names: ['notes/a.png'], created_at: 2n })]
		const find = (path: string) => {
			const target = documentPath(path, doc)
			return target.kind === 'task' ? findDocumentFile(target, doc, sources(own))?.id : target.kind
		}
		expect(find('a.png')).toBe('moved')
		expect(find('../../outside.png')).toBeUndefined()
		expect(find('../../../evidence/a.png')).toBeUndefined()
	})

	test('opens a file of another task in that task', () => {
		const theirs = row('theirs', 'shots/a.png', { task_id: OTHER })
		expect(findDocumentPath('.humanlayer/tasks/other/shots/a.png', doc, sources([], [theirs]))).toEqual({
			kind: 'task',
			artifact: theirs,
			taskId: OTHER,
		})
	})
})
