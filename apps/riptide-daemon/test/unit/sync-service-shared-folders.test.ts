import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { createCollection } from '@tanstack/db'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { CompleteCollection, SharedFolderRow } from '@/lib/follow-shared-folders'
import { SyncManager, SyncService, type SyncServiceOptions } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'
import { TaskFolder } from '@/lib/task-folder/task-folder'
import type { ORPCClient } from '@/orpc/client'

import { createUniqueTempDir } from '../helpers/concurrency'
import { isolatedTaskFolders } from '../helpers/isolated-task-folders'

/**
 * A collection that a test fills, as Electric would. It is a real one, because the library decides which
 * changes a subscriber hears about. It has no rows to show before it is ready.
 */
class FilledCollection<Row extends { id: string }> implements CompleteCollection<Row> {
	private fill: (rows: readonly Row[]) => void = () => {}
	private readonly collection = createCollection<Row, string>({
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady, collection }) => {
				this.fill = (rows) => {
					const kept = new Set(rows.map((row) => row.id))
					begin()
					for (const [key, value] of collection.entries())
						if (!kept.has(key)) write({ type: 'delete', value })
					for (const value of rows) write({ type: collection.has(value.id) ? 'update' : 'insert', value })
					commit()
					markReady()
				}
			},
		},
	})

	get toArray(): readonly Row[] {
		return this.collection.toArray
	}
	get isClosed(): boolean {
		return this.collection.status === 'cleaned-up'
	}
	set(rows: readonly Row[]): void {
		this.fill(rows)
	}
	onFirstReady(callback: () => void): void {
		this.collection.onFirstReady(callback)
	}
	subscribeChanges(callback: () => void, options: { includeInitialState: false }) {
		return this.collection.subscribeChanges(callback, options)
	}
	cleanup(): Promise<void> {
		return this.collection.cleanup()
	}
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
let shares: FilledCollection<SharedFolderRow>
let files: FilledCollection<ArtifactData>
let opened: string[]
let canShare: boolean

const start = (options: SyncServiceOptions = {}) => {
	const tasks = { toArray: [{ id: 'source', name: 'Design system', slug: 'design-system' }] }
	return new SyncService({} as ORPCClient, 'http://localhost', 'token', tasks as unknown as TasksCollection, {
		...isolatedTaskFolders(root),
		createArtifactsCollection: (_origin, _token, taskId) => ({
			collection: ownArtifacts(
				taskId === 'source' ? [artifact('tokens/colors.txt', 'blue')] : [artifact('plan.md', 'the plan')],
			),
		}),
		openSharedFolders: (taskId) => {
			opened.push(taskId)
			return taskId === 'task' ? shares : new FilledCollection()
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
const openTask = (taskId = 'task') => service.ensureTaskSync(taskId, join(root, 'cwd', taskId))
const pathIn = (taskId: string, name: string) => join(root, 'artifacts', taskId, name)
const read = (taskId: string, name: string) => readFile(pathIn(taskId, name), 'utf8').catch(() => undefined)

beforeEach(async () => {
	root = await createUniqueTempDir('sync-shared-folders-test')
	shares = new FilledCollection()
	files = new FilledCollection()
	opened = []
	canShare = true
	service = start()
})
afterEach(async () => {
	await service.shutdown()
	await rm(root, { recursive: true, force: true })
})

describe('shared folders of a task', () => {
	test('are there when a session starts, which hears where they come from', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue'), artifact('tokens-old/colors.txt', 'grey')])
		const task = await openTask()
		await service.shutdown()

		expect(opened).toEqual(['task', 'source/tokens'])
		expect(await read('task', 'design/colors.txt')).toBe('blue')
		expect(await readdir(pathIn('task', 'design'))).toEqual(['colors.txt'])
		expect(task.getSharedFolders()).toEqual([
			{ name: 'design', source: 'tokens/ in the task "Design system" (source)', isEmpty: false },
		])
		expect([shares.isClosed, files.isClosed]).toEqual([true, true])
	})

	test('are not asked for while the server cannot share folders, and are once it can', async () => {
		canShare = false
		const task = await openTask()
		expect([opened, task.getSharedFolders()]).toEqual([[], []])

		canShare = true
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		expect(await openTask()).toBe(task)
		expect(task.getSharedFolders()).toHaveLength(1)
	})

	test('stay on disk while this host cannot reach the server, and go when the server says so', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		await openTask()
		await service.shutdown()

		shares = new FilledCollection()
		files = new FilledCollection()
		service = start()
		const task = await openTask()
		expect(await task.createSessionManager('session').restoreSharedFolders()).toMatchObject({ undone: [] })
		expect(await read('task', 'design/colors.txt')).toBe('blue')
		expect(task.createSessionManager('session').isInSharedFolder('design/colors.txt')).toBe(true)

		shares.set([share])
		expect(await read('task', 'design/colors.txt')).toBe('blue')
		files.set([]) // access was taken away
		await service.shutdown()
		expect(await read('task', 'design/colors.txt')).toBeUndefined()
	})

	test('keep their files from being sent while the record from before a restart is still loading', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		await openTask()
		await service.shutdown()

		const upsert = vi.fn(async () => ({ artifactId: 'artifact-new', transactionId: '1', created: true }))
		const folder = new TaskFolder(isolatedTaskFolders(root).taskFolderPaths('task'), () =>
			Promise.reject(new Error('no downloads in this test')),
		)
		const manager = new SyncManager({
			orpc: { artifacts: { upsert } } as unknown as ORPCClient,
			taskId: 'task',
			sessionId: 'session',
			collection: undefined,
			folder,
		})
		const file = { name: 'design/colors.txt', path: pathIn('task', 'design/colors.txt') }
		expect(await manager.send(file, { type: 'Read', contents: { file_path: file.path } })).toEqual({
			status: 'refused',
			reason: 'it is in a folder that another task shares with this one',
		})
		expect(upsert).not.toHaveBeenCalled()
		await folder.flush()
	})

	test('go away when the folder is no longer shared, and their source is not followed any more', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		const task = await openTask()
		shares.set([])
		await service.shutdown()
		expect(await read('task', 'design/colors.txt')).toBeUndefined()
		expect(files.isClosed).toBe(true)
		expect(task.getSharedFolders()).toEqual([])
	})

	test('lose the files that leave the source folder, or that this user may not read any more', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue'), artifact('tokens/sizes.txt', 'big')])
		await openTask()
		await expect.poll(() => read('task', 'design/sizes.txt')).toBe('big')

		files.set([artifact('tokens/colors.txt', 'blue')])
		await expect.poll(() => read('task', 'design/sizes.txt')).toBeUndefined()
		expect(await read('task', 'design/colors.txt')).toBe('blue')

		files.set([])
		await expect.poll(() => read('task', 'design/colors.txt')).toBeUndefined()
	})

	test('do not stop a task from starting when they cannot be followed', async () => {
		service = start({
			openSharedFolders: () => {
				throw new Error('no sync')
			},
		})
		await openTask()
		await expect.poll(() => read('task', 'plan.md')).toBe('the plan')
	})

	test('are separate from the source task, when this host runs that too', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		const [task, source] = await Promise.all([openTask(), openTask('source')])
		await mkdir(pathIn('task', 'design'), { recursive: true })
		await rm(pathIn('task', 'design/colors.txt'), { force: true })
		await writeFile(pathIn('task', 'design/colors.txt'), 'green')

		const { undone } = await task.createSessionManager('one').restoreSharedFolders()
		expect(undone).toEqual([{ path: 'design/colors.txt', trashed: '.trash/design/colors.txt' }])
		expect(await read('task', 'design/colors.txt')).toBe('blue')

		const manager = source.createSessionManager('two')
		expect(manager.isInSharedFolder('tokens/colors.txt')).toBe(false)
		await writeFile(pathIn('source', 'tokens/colors.txt'), 'red') // the source's own file can be changed
		expect(await manager.restoreSharedFolders()).toEqual({ undone: [], movedBack: [], localOnly: [] })
		expect(await read('source', 'tokens/colors.txt')).toBe('red')
	})

	test('never send a file to the cloud, whoever asks', async () => {
		shares.set([share])
		files.set([artifact('tokens/colors.txt', 'blue')])
		const manager = (await openTask()).createSessionManager('session')
		const file = { name: 'Design/colors.txt', path: pathIn('task', 'design/colors.txt') }
		expect(await manager.send(file)).toMatchObject({ status: 'refused' })
	})
})
