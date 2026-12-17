import { dirname, join } from 'node:path'

import type { ArtifactCollectionLike, ArtifactData } from '@/collections/types'
import type { ISyncManager } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'
import { TaskFolder } from '@/lib/task-folder/task-folder'

type UpsertCall = Parameters<ISyncManager['upsertArtifact']>[0]
type UploadCall = Omit<Parameters<ISyncManager['uploadS3Artifact']>[0], 'bytes'>

/**
 * A sync manager for hook tests: a real task folder, with a cloud that only holds `rows`. Set
 * `refusal` to make every upload fail with it.
 */
export function createFolderSyncManager(input: {
	/** Where the hook's files are. */
	folder: string
	rows?: ReadonlyArray<Partial<ArtifactData> & { file_name: string; content_hash: string }>
}) {
	const cloud: { refusal: unknown } = { refusal: undefined }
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
	const manager: ISyncManager = {
		upsertArtifact: (artifact) =>
			folder.save(artifact.fileName, hashText(artifact.content), async () => {
				if (cloud.refusal) throw cloud.refusal
				upserts.push(artifact)
				return { artifactId: `text-${upserts.length}` }
			}),
		uploadS3Artifact: ({ bytes: _bytes, ...artifact }) =>
			folder.save(artifact.fileName, artifact.contentHash, async () => {
				if (cloud.refusal) throw cloud.refusal
				uploads.push(artifact)
				return { artifactId: `binary-${uploads.length}` }
			}),
		findSaved: (fileName, filePath) =>
			folder.findSaved(fileName, filePath, () => rows.find((row) => row.file_name === fileName)),
		getCollection: () => collection,
	}
	return { manager, upserts, uploads, cloud, flush: () => folder.flush() }
}

/** The shape of an error the daemon API defines, such as the one for a file over the size limit. */
export const refusedByApi = (message: string) =>
	Object.assign(new Error('Bad request'), { code: 'BAD_REQUEST', data: { message } })
