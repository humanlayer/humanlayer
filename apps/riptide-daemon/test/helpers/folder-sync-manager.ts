import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'

import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import { SyncManager } from '@/lib/sync-service'
import { TaskFolder } from '@/lib/task-folder/task-folder'
import type { ORPCClient } from '@/orpc/client'

type UpsertCall = Parameters<ORPCClient['artifacts']['upsert']>[0]
type UploadCall = Parameters<ORPCClient['artifacts']['createUpload']>[0]

/** File storage that takes every upload. It lives as long as the test file. */
let storage: Promise<string> | undefined
const storageUrl = () =>
	(storage ??= new Promise((resolve) => {
		const server = createServer((request, response) => {
			request.resume().on('end', () => response.end())
		})
		server.unref()
		server.listen(0, '127.0.0.1', () =>
			resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/upload`),
		)
	}))

/** Task folders made here that may still write their records. */
const folders = new Set<TaskFolder>()

/**
 * Writes the records of the task folders made so far. A record is written a moment after a change, so
 * a test calls this before it deletes its folder, or the record can appear while that is deleted.
 */
export async function flushFolderSyncManagers(): Promise<void> {
	const open = [...folders]
	folders.clear()
	await Promise.all(open.map((folder) => folder.flush()))
}

/**
 * The daemon's real sync manager and task folder for hook tests, with a cloud that only holds
 * `rows`. Set `refusal` to make every upload fail with it.
 */
export function createFolderSyncManager(input: {
	/** Where the hook's files are. */
	folder: string
	rows?: ReadonlyArray<Partial<ArtifactData> & { file_name: string; content_hash: string }>
}) {
	const cloud: { refusal: unknown; designQuestionsResolved?: boolean } = { refusal: undefined }
	const upserts: UpsertCall[] = []
	const uploads: UploadCall[] = []
	const rows = (input.rows ?? []).map(
		(row, index) =>
			({
				id: `existing-${index}`,
				content: '',
				storage_type: 'postgres',
				is_deleted: false,
				...row,
			}) as ArtifactData,
	)
	const collection: ArtifactCollectionLike = {
		toArray: rows,
		toArrayWhenReady: async () => rows,
		subscribeChanges: () => ({ unsubscribe: () => {} }),
	}
	const folder = new TaskFolder(
		{ storagePath: input.folder, recordPath: join(dirname(input.folder), 'artifact-record.json') },
		() => Promise.reject(new Error('No test should download')),
	)
	folders.add(folder)
	const orpc = {
		artifacts: {
			upsert: async (body: UpsertCall) => {
				if (cloud.refusal) throw cloud.refusal
				upserts.push(body)
				const { designQuestionsResolved } = cloud
				return {
					artifactId: `text-${upserts.length}`,
					transactionId: '1',
					created: true,
					designQuestionsResolved,
				}
			},
			createUpload: async (body: UploadCall) => {
				if (cloud.refusal) throw cloud.refusal
				uploads.push(body)
				return { artifactId: `binary-${uploads.length}`, transactionId: '1', uploadUrl: await storageUrl() }
			},
		},
	} as unknown as ORPCClient
	const manager = new SyncManager({
		orpc,
		taskId: 'task-uuid',
		sessionId: 'test-session-id',
		collection,
		folder,
		backoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
	})
	return { manager, upserts, uploads, cloud, folder, flush: () => folder.flush() }
}

/** The shape of an error the daemon API defines, such as the one for a file over the size limit. */
export const refusedByApi = (message: string) =>
	Object.assign(new Error('Bad request'), { status: 400, code: 'BAD_REQUEST', data: { message } })
