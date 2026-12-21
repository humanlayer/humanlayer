import { createHash } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, expect, test } from 'vitest'

import type { TasksCollection } from '@/collections/electric/tasks'
import type { ArtifactChangeMessage, ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import { SyncService, type SyncServiceOptions } from '@/lib/sync-service'
import type { ORPCClient } from '@/orpc/client'

import { createUniqueTempDir } from '../helpers/concurrency'
import { isolatedTaskFolders } from '../helpers/isolated-task-folders'

// SyncService runs for real on a temporary folder. Only the network is fake: the API, the rows, and S3.
// Every test is about one image, `shot.png`, and `stored` is what S3 holds for it.
let stored: Buffer | undefined
let refuseBytes = false
const bucketServer = createServer((request, response) => {
	if (request.method !== 'PUT') return void response.writeHead(stored ? 200 : 404).end(stored)
	const chunks: Buffer[] = []
	request.on('data', (chunk: Buffer) => chunks.push(chunk))
	request.on('end', () => {
		if (refuseBytes) return void response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>')
		stored = Buffer.concat(chunks)
		response.writeHead(200).end()
	})
})
await new Promise<void>((resolve) => bucketServer.listen(0, '127.0.0.1', resolve))
const bucketUrl = () => `http://127.0.0.1:${(bucketServer.address() as AddressInfo).port}/shot.png`

let root: string
let service: SyncService | undefined
/** The rows that the API saved. A test delivers them to the host, as Electric would. */
let committed: ArtifactData[]
let deliver: (row: ArtifactData) => void

const commit = (contentHash: string) => {
	const row = { id: 'shot', file_name: 'shot.png', content: '', content_hash: contentHash, task_slug: 'data-safety' }
	committed.push({ ...row, storage_type: 's3', s3_key: 'shot.png', is_deleted: false })
	return committed.at(-1)!
}
const orpc = {
	artifacts: {
		createUpload: async ({ contentHash }: { contentHash: string }) => ({
			artifactId: commit(contentHash).id,
			uploadUrl: bucketUrl(),
		}),
		requestUpload: async () => ({ uploadUrl: bucketUrl(), headers: {} }),
		saveUpload: async ({ contentHash }: { contentHash: string }) => ({ artifactId: commit(contentHash).id }),
		downloadUrl: async () => ({ downloadUrl: bucketUrl() }),
	},
} as unknown as ORPCClient

const collection: ArtifactCollectionLike = {
	toArray: [],
	toArrayWhenReady: async () => [],
	subscribeChanges: (listener) => {
		deliver = (row) => listener([{ type: 'update', key: row.id, value: row }])
		return { unsubscribe: () => {} }
	},
}

const pathOf = (fileName: string) => join(root, 'artifacts', 'task', fileName)
const read = (fileName: string) => readFile(pathOf(fileName), 'utf8')
/** Long enough for the folder to do its worst with a row. There is nothing to await when it should do nothing. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 120))

/** Starts the daemon with a local `shot.png`, and returns what a hook does after an agent wrote it. */
async function startDaemon(serverCan?: SyncServiceOptions['serverCan']) {
	const tasks = { toArray: [{ id: 'task', name: 'Data safety', slug: 'data-safety' }] } as unknown as TasksCollection
	service = new SyncService(orpc, 'http://sync.test', 'token', tasks, {
		...isolatedTaskFolders(root),
		createArtifactsCollection: () => ({ collection }),
		uploadBackoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
		downloadTiming: { firstWaitMs: 1, stallMs: 1_000 },
		serverCan,
	})
	const manager = (await service.ensureTaskSync('task', join(root, 'cwd'))).createSessionManager('session')
	await writeFile(pathOf('shot.png'), 'local')
	return () => manager.send({ name: 'shot.png', path: pathOf('shot.png') }, { type: 'Write', contents: {} })
}

beforeEach(async () => {
	root = await createUniqueTempDir('sync-data-safety-test')
	;[committed, stored, refuseBytes] = [[], undefined, false]
})
afterEach(async () => {
	await service?.shutdown()
	await rm(root, { recursive: true, force: true })
})
afterAll(() => void bucketServer.close())

test('an image never gets a row without its bytes, also before the server has said what it can do', async () => {
	const save = await startDaemon(() => undefined)
	refuseBytes = true
	expect(await save()).toMatchObject({ status: 'failed' })
	expect(committed).toEqual([])

	refuseBytes = false
	expect(await save()).toMatchObject({ status: 'saved' })
	expect([committed.length, stored?.toString()]).toEqual([1, 'local'])
})

test('an image whose bytes never reached the cloud survives a newer version from the cloud, in the trash', async () => {
	const save = await startDaemon()
	refuseBytes = true
	expect(await save()).toMatchObject({ status: 'failed', reason: expect.stringContaining('HTTP 403 AccessDenied') })
	deliver(committed[0]!) // the API saved the row before the bytes failed
	await settle()

	stored = Buffer.from('remote')
	deliver(commit(createHash('sha256').update('remote').digest('hex')))
	await settle()

	expect(await read('shot.png')).toBe('remote')
	expect(await read('.trash/shot.png')).toBe('local')
})
