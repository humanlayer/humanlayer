import { createHash } from 'node:crypto'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'

import type { Artifact } from '@humanlayer/db/tables/artifacts'
import { hash } from 'ohash'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { TasksCollection } from '@/collections/electric/tasks'
import { ensureArtifactSymlink, getArtifactStoragePath } from '@/lib/artifact-paths'
import { SyncService, type SyncServiceOptions } from '@/lib/sync-service'
import type { ORPCClient } from '@/orpc/client'

// The whole sync path runs for real: SyncService, the daemon's artifact collection, TanStack DB and
// files in a private home. Only the network is fake: Electric's stream, the API, and S3.

const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'sync-data-safety-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})

interface SyncStream {
	begin(): void
	write(message: { type: 'insert' | 'update' | 'delete'; value: Artifact }): void
	commit(): void
}

const electric = vi.hoisted(() => ({
	streams: new Set<unknown>(),
	snapshot: [] as unknown[],
	confirmTransaction: (): Promise<void> => new Promise(() => {}),
}))
vi.mock('@tanstack/electric-db-collection', () => ({
	electricCollectionOptions: (config: { getKey: (row: Artifact) => string; schema: unknown }) => ({
		getKey: config.getKey,
		schema: config.schema,
		startSync: true,
		sync: {
			sync: (stream: SyncStream & { markReady(): void }) => {
				stream.begin()
				for (const value of electric.snapshot) stream.write({ type: 'insert', value: value as Artifact })
				stream.commit()
				stream.markReady()
				electric.streams.add(stream)
				return () => electric.streams.delete(stream)
			},
		},
		utils: { awaitTxId: () => electric.confirmTransaction() },
	}),
}))

const bucket = new Map<string, Buffer>()
const bucketServer = createServer((request, response) => {
	const key = request.url ?? ''
	if (request.method === 'PUT') {
		const chunks: Buffer[] = []
		request.on('data', (chunk: Buffer) => chunks.push(chunk))
		request.on('end', () => {
			if (cloud.refuseBytes) return response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>')
			bucket.set(key, Buffer.concat(chunks))
			response.writeHead(200).end()
		})
		return
	}
	const object = bucket.get(key)
	if (object) response.writeHead(200).end(object)
	else response.writeHead(404).end()
})
await new Promise<void>((resolve) => bucketServer.listen(0, '127.0.0.1', resolve))
const bucketOrigin = `http://127.0.0.1:${(bucketServer.address() as AddressInfo).port}`

const taskSlug = 'data-safety'
let taskId: string
let cwd: string
let service: SyncService | undefined

/** The server side of the sync: it commits saves, and a test decides when Electric delivers each row. */
const cloud = {
	refuse: undefined as Error | undefined,
	refuseBytes: false,
	committed: [] as Artifact[],
	row(fileName: string, change: Partial<Artifact>): Artifact {
		const current = this.committed.findLast((row) => row.file_name === fileName)
		const row: Artifact = {
			id: crypto.randomUUID(),
			task_id: taskId,
			task_slug: taskSlug,
			resource_owner_user_id: 'user',
			organization_id: crypto.randomUUID(),
			file_name: fileName,
			former_names: null,
			content: '',
			content_hash: '',
			frontmatter: {},
			created_by: 'user',
			created_at: 1n,
			last_updated_at: 1n,
			share_key: null,
			shared_by: null,
			share_enabled: false,
			public_permission: 'off',
			is_deleted: false,
			storage_type: 'postgres',
			s3_key: null,
			content_type: null,
			file_size_bytes: null,
			...current,
			...change,
		}
		this.committed.push(row)
		return row
	},
	text(fileName: string, content: string, change: Partial<Artifact> = {}): Artifact {
		return this.row(fileName, { content, content_hash: hash(content), storage_type: 'postgres', ...change })
	},
	binary(fileName: string, bytes: Buffer): Artifact {
		bucket.set(`/${fileName}`, bytes)
		const contentHash = createHash('sha256').update(bytes).digest('hex')
		return this.row(fileName, { content_hash: contentHash, storage_type: 's3', s3_key: fileName })
	},
	deliver(row: Artifact, type: 'insert' | 'update' | 'delete' = 'update'): void {
		for (const stream of electric.streams as Set<SyncStream>) {
			stream.begin()
			stream.write({ type, value: row })
			stream.commit()
		}
	},
}

const orpc = {
	artifacts: {
		upsert: async (input: { id?: string; fileName: string; content: string }) => {
			if (cloud.refuse) throw cloud.refuse
			const known = cloud.committed.some((row) => row.file_name === input.fileName)
			const row = cloud.text(input.fileName, input.content, !known && input.id ? { id: input.id } : {})
			return { artifactId: row.id, transactionId: '1', created: !known }
		},
		createUpload: async (input: { fileName: string; contentHash: string }) => {
			if (cloud.refuse) throw cloud.refuse
			const row = cloud.row(input.fileName, {
				content: '',
				content_hash: input.contentHash,
				storage_type: 's3',
				s3_key: input.fileName,
			})
			return { artifactId: row.id, uploadUrl: `${bucketOrigin}/${input.fileName}`, transactionId: '1' }
		},
		requestUpload: async ({ fileName }: { fileName: string }) => ({
			uploadUrl: bucketOrigin + '/' + fileName,
			headers: {},
		}),
		saveUpload: async ({ fileName, contentHash }: { fileName: string; contentHash: string }) => {
			const change = { content: '', content_hash: contentHash, storage_type: 's3', s3_key: fileName }
			return { artifactId: cloud.row(fileName, change).id, transactionId: '1' }
		},
		downloadUrl: async ({ artifactId }: { artifactId: string }) => {
			const row = cloud.committed.findLast((candidate) => candidate.id === artifactId)
			return { downloadUrl: `${bucketOrigin}/${row?.file_name}` }
		},
	},
} as unknown as ORPCClient

const pathOf = (fileName: string) => join(getArtifactStoragePath(taskId), fileName)
const read = (fileName: string) => readFile(pathOf(fileName), 'utf8')
const exists = (fileName: string) =>
	access(pathOf(fileName)).then(
		() => true,
		() => false,
	)

async function writeLocally(fileName: string, content: string | Buffer): Promise<void> {
	await mkdir(dirname(pathOf(fileName)), { recursive: true })
	await writeFile(pathOf(fileName), content)
}

/** Starts the daemon's side of the task. Calling it again is a daemon restart. */
async function startDaemon({ serverCan }: Pick<SyncServiceOptions, 'serverCan'> = {}) {
	await service?.shutdown()
	const tasks = { toArray: [{ id: taskId, name: 'Data safety', slug: taskSlug }] } as unknown as TasksCollection
	service = new SyncService(orpc, 'http://sync.test', 'token', tasks, {
		setupArtifactPaths: ensureArtifactSymlink,
		uploadBackoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
		downloadTiming: { firstWaitMs: 1, stallMs: 1_000 },
		serverCan,
	})
	const context = await service.ensureTaskSync(taskId, cwd)
	await settle()
	return context.createSessionManager('session')
}

type Manager = Awaited<ReturnType<typeof startDaemon>>

/** What a hook does after an agent's tool call. */
const save = (manager: Manager, fileName: string) =>
	manager.send({ name: fileName, path: pathOf(fileName) }, { type: 'Write', contents: {} })

/** Long enough for the disk writer to do its worst with a row. There is nothing to await when it should do nothing. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 120))

beforeEach(async () => {
	taskId = crypto.randomUUID()
	cwd = join(await testHome, `worktree-${taskId}`)
	await mkdir(cwd, { recursive: true })
	cloud.refuse = undefined
	cloud.refuseBytes = false
	cloud.committed = []
	bucket.clear()
	electric.snapshot = []
	electric.confirmTransaction = () => new Promise(() => {})
})

afterEach(async () => {
	await service?.shutdown()
	service = undefined
})

afterAll(async () => {
	bucketServer.close()
	await rm(await testHome, { recursive: true, force: true })
})

describe('a failed upload never touches the file', () => {
	test.each(['notes.md', 'evidence/notes.md'])('a new text file stays: %s', async (fileName) => {
		const manager = await startDaemon()
		await writeLocally(fileName, 'the only copy')
		cloud.refuse = new Error('Payload too large')

		expect(await save(manager, fileName)).toEqual({ status: 'failed', reason: 'Payload too large' })
		await settle()

		expect(await read(fileName)).toBe('the only copy')
		expect(await exists(`.trash/${fileName}`)).toBe(false)
	})

	test('an edit to a text file stays', async () => {
		electric.snapshot = [cloud.text('plan.md', 'saved')]
		const manager = await startDaemon()
		await writeLocally('plan.md', 'edited, never saved')
		cloud.refuse = new Error('Payload too large')

		expect(await save(manager, 'plan.md')).toEqual({ status: 'failed', reason: 'Payload too large' })
		await settle()

		expect(await read('plan.md')).toBe('edited, never saved')
	})

	test.each([
		['when the server saves after the upload', (capability: string) => capability === 'saveAfterUpload'],
		['before the server has said what it can do', () => undefined],
	])('an image never gets a row without its bytes, %s', async (_when, serverCan) => {
		const manager = await startDaemon({ serverCan })
		await writeLocally('shot.png', Buffer.from('local'))
		cloud.refuseBytes = true
		expect(await save(manager, 'shot.png')).toMatchObject({ status: 'failed' })
		expect(cloud.committed).toEqual([])

		cloud.refuseBytes = false
		expect(await save(manager, 'shot.png')).toMatchObject({ status: 'saved' })
		expect(cloud.committed).toHaveLength(1)
		expect(bucket.get('/shot.png')?.toString()).toBe('local')
		expect(await manager.findSaved('shot.png', pathOf('shot.png'))).toMatchObject({
			artifactId: cloud.committed[0]?.id,
		})
	})

	test('an image whose bytes S3 refused is reported, and survives a later change in the cloud', async () => {
		const manager = await startDaemon()
		await writeLocally('shot.png', Buffer.from('local'))
		cloud.refuseBytes = true

		expect(await save(manager, 'shot.png')).toMatchObject({
			status: 'failed',
			reason: expect.stringContaining('HTTP 403 AccessDenied'),
		})
		cloud.deliver(cloud.committed[0]!, 'insert') // the API saved the row before the bytes failed
		await settle()
		cloud.refuseBytes = false
		cloud.deliver(cloud.binary('shot.png', Buffer.from('remote')))
		await settle()

		expect(await read('shot.png')).toBe('remote')
		expect(await read('.trash/shot.png')).toBe('local')
	})
})

describe('an echo of an earlier save never replaces a later one', () => {
	test('two quick image saves', async () => {
		const manager = await startDaemon()
		await writeLocally('shot.png', Buffer.from('first'))
		await save(manager, 'shot.png')
		await writeLocally('shot.png', Buffer.from('second'))
		await save(manager, 'shot.png')
		bucket.set('/shot.png', Buffer.from('first')) // what a download for the first row could still return

		cloud.deliver(cloud.committed[0]!, 'insert')
		await settle()

		expect(await read('shot.png')).toBe('second')
	})

	test('two quick text saves', async () => {
		const manager = await startDaemon()
		await writeLocally('plan.md', 'first')
		await save(manager, 'plan.md')
		await writeLocally('plan.md', 'second')
		await save(manager, 'plan.md')

		cloud.deliver(cloud.committed[0]!, 'insert')
		await settle()
		expect(await read('plan.md')).toBe('second')

		cloud.deliver(cloud.committed[1]!)
		await settle()
		expect(await read('plan.md')).toBe('second')
	})

	test('two quick text saves whose echoes come after the wait for them has timed out', async () => {
		electric.confirmTransaction = () => Promise.reject(new Error('timeout waiting for txid'))
		const manager = await startDaemon()
		await writeLocally('plan.md', 'first')
		await save(manager, 'plan.md')
		await writeLocally('plan.md', 'second')
		await save(manager, 'plan.md')
		await settle()

		cloud.deliver(cloud.committed[0]!, 'insert')
		await settle()

		expect(await read('plan.md')).toBe('second')
	})
})

describe('a restart', () => {
	test('keeps an edit that never uploaded, and takes rows that did change', async () => {
		electric.snapshot = [cloud.text('plan.md', 'saved'), cloud.text('notes.md', 'old')]
		await startDaemon()
		expect(await read('plan.md')).toBe('saved')
		await writeLocally('plan.md', 'edited while offline')

		electric.snapshot = [cloud.committed[0]!, cloud.text('notes.md', 'new')]
		await startDaemon()

		expect(await read('plan.md')).toBe('edited while offline')
		expect(await read('notes.md')).toBe('new')
	})
})

describe('deletes', () => {
	test('move a nested file to the trash, with its folders', async () => {
		electric.snapshot = [cloud.binary('uploads/b.png', Buffer.from('image'))]
		await startDaemon()
		expect(await read('uploads/b.png')).toBe('image')

		cloud.deliver(cloud.row('uploads/b.png', { is_deleted: true }))
		await settle()

		expect(await exists('uploads/b.png')).toBe(false)
		expect(await read('.trash/uploads/b.png')).toBe('image')
	})

	test('leave a file that holds an edit the cloud does not have', async () => {
		electric.snapshot = [cloud.text('plan.md', 'saved')]
		await startDaemon()
		await writeLocally('plan.md', 'edited, not saved yet')

		cloud.deliver(cloud.row('plan.md', { is_deleted: true }))
		await settle()

		expect(await read('plan.md')).toBe('edited, not saved yet')
	})
})

describe('a restore', () => {
	test('removes a trash copy only when the cloud has the same content', async () => {
		electric.snapshot = [
			cloud.text('same.md', 'same', { is_deleted: true }),
			cloud.text('unsaved.md', 'cloud copy', { is_deleted: true }),
		]
		await writeLocally('.trash/same.md', 'same')
		await writeLocally('.trash/unsaved.md', 'the only copy of this edit')
		await startDaemon()

		cloud.deliver(cloud.row('same.md', { is_deleted: false }))
		cloud.deliver(cloud.row('unsaved.md', { is_deleted: false }))
		await settle()

		expect(await read('same.md')).toBe('same')
		expect(await exists('.trash/same.md')).toBe(false)
		expect(await read('unsaved.md')).toBe('cloud copy')
		expect(await read('.trash/unsaved.md')).toBe('the only copy of this edit')
	})
})
