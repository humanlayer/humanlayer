import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { CompleteCollection, SharedFolderRow } from '@/lib/follow-shared-folders'
import { SyncService, type SyncServiceOptions } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'
import type { ORPCClient } from '@/orpc/client'

import { createUniqueTempDir } from '../helpers/concurrency'
import { isolatedTaskFolders } from '../helpers/isolated-task-folders'

/** A collection that is ready with its rows, as Electric's is once it has synced. */
const readyWith = <Row>(rows: readonly Row[]) => {
	const collection = {
		toArray: rows,
		isClosed: false,
		onFirstReady: (callback: () => void) => callback(),
		subscribeChanges: () => ({ unsubscribe: () => {} }),
		cleanup: async () => void (collection.isClosed = true),
	}
	return collection satisfies CompleteCollection<Row>
}
const artifact = (fileName: string, content: string): ArtifactData => ({
	id: `artifact-${fileName}`,
	file_name: fileName,
	content,
	content_hash: hashText(content),
	task_slug: 'slug',
	storage_type: 'postgres',
	s3_key: null,
	is_deleted: false,
})
const ownArtifacts = (rows: readonly ArtifactData[]): ArtifactCollectionLike => ({
	toArray: rows,
	toArrayWhenReady: async () => rows,
	subscribeChanges: (callback) => {
		callback(rows.map((value) => ({ type: 'insert', key: value.id, value })))
		return { unsubscribe: () => {} }
	},
})

const share: SharedFolderRow = { id: 'share', name: 'design', source_task_id: 'source', source_path: 'tokens' }

let root: string
let service: SyncService
let shares: ReturnType<typeof readyWith<SharedFolderRow>>
let files: ReturnType<typeof readyWith<ArtifactData>>
let opened: string[]
let canShare: boolean

const start = (options: SyncServiceOptions = {}) => {
	const tasks = { toArray: [{ id: 'source', name: 'Design system', slug: 'design-system' }] }
	return new SyncService({} as ORPCClient, 'http://localhost', 'token', tasks as unknown as TasksCollection, {
		...isolatedTaskFolders(root),
		createArtifactsCollection: () => ({ collection: ownArtifacts([artifact('plan.md', 'the plan')]) }),
		openSharedFolders: (taskId) => {
			opened.push(taskId)
			return shares
		},
		openSharedFiles: (taskId, path) => {
			opened.push(`${taskId}/${path}`)
			return files
		},
		serverCan: () => canShare,
		readyTimeoutMs: 50,
		...options,
	})
}
const openTask = () => service.ensureTaskSync('task', join(root, 'cwd'))
const read = (name: string) => readFile(join(root, 'artifacts', 'task', name), 'utf8').catch(() => undefined)

beforeEach(async () => {
	root = await createUniqueTempDir('sync-shared-folders-test')
	shares = readyWith([share])
	files = readyWith([artifact('tokens/colors.txt', 'blue')])
	opened = []
	canShare = true
	service = start()
})
afterEach(async () => {
	await service.shutdown()
	await rm(root, { recursive: true, force: true })
})

test('shared folders are there when a session starts, which hears where they come from', async () => {
	const task = await openTask()
	await service.shutdown()

	expect(opened).toEqual(['task', 'source/tokens'])
	expect(await read('design/colors.txt')).toBe('blue')
	expect(task.getSharedFolders()).toEqual([
		{ name: 'design', source: 'tokens/ in the task "Design system" (source)', isEmpty: false },
	])
	expect([shares.isClosed, files.isClosed]).toEqual([true, true])
})

test('shared folders are not asked for while the server cannot share folders, and are once it can', async () => {
	canShare = false
	const task = await openTask()
	expect([opened, task.getSharedFolders()]).toEqual([[], []])

	canShare = true
	expect(await openTask()).toBe(task)
	expect(task.getSharedFolders()).toHaveLength(1)
})

test('shared folders that cannot be followed do not stop a task from starting', async () => {
	await service.shutdown()
	service = start({
		openSharedFolders: () => {
			throw new Error('no sync')
		},
	})
	await openTask()
	await expect.poll(() => read('plan.md')).toBe('the plan')
})
