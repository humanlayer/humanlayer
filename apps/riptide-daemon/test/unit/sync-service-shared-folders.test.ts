import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { CompleteCollection, SharedFolderRow } from '@/lib/follow-shared-folders'
import { SyncService, type SyncServiceOptions } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'
import type { ORPCClient } from '@/orpc/client'

import { createUniqueTempDir } from '../helpers/concurrency'
import { isolatedTaskFolders } from '../helpers/isolated-task-folders'

/** An Electric collection that a test fills. It has no rows to show before it is ready. */
class FakeCollection<Row> implements CompleteCollection<Row> {
	toArray: readonly Row[] = []
	isClosed = false
	private isReady = false
	private readonly waiting: Array<() => void> = []
	private readonly subscribers = new Set<() => void>()

	set(rows: readonly Row[]): void {
		this.toArray = rows
		this.isReady = true
		for (const callback of this.waiting.splice(0)) callback()
		for (const callback of this.subscribers) callback()
	}
	onFirstReady(callback: () => void): void {
		if (this.isReady) callback()
		else this.waiting.push(callback)
	}
	subscribeChanges(callback: () => void) {
		this.subscribers.add(callback)
		return { unsubscribe: () => this.subscribers.delete(callback) }
	}
	async cleanup(): Promise<void> {
		this.isClosed = true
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
let shares: FakeCollection<SharedFolderRow>
let files: FakeCollection<ArtifactData>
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
			return taskId === 'task' ? shares : new FakeCollection()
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
	shares = new FakeCollection()
	files = new FakeCollection()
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

		shares = new FakeCollection()
		files = new FakeCollection()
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
