import type { ArtifactCollectionLike } from '@/collections/types'

/** Uploads for one session. Both upload methods reject when the upload fails, and leave the file alone. */
export interface ISyncManager {
	upsertArtifact(input: {
		fileName: string
		content: string
		operationType: 'Write' | 'Edit' | 'MultiEdit' | 'Read'
		operationContents: Record<string, unknown>
		frontmatter?: Record<string, unknown>
	}): Promise<{ artifactId: string; designQuestionsResolved?: boolean }>
	uploadS3Artifact(params: {
		fileName: string
		contentType: string
		contentHash: string
		fileSizeBytes: number
		bytes: ArrayBuffer
	}): Promise<{ artifactId: string }>
	/**
	 * The artifact that already holds this file's content, or undefined when the file has something
	 * to upload. A newer version in the cloud doesn't count: the file is out of date, not edited.
	 */
	findSaved(fileName: string, filePath: string): Promise<{ artifactId: string; hash: string } | undefined>
	getCollection(): ArtifactCollectionLike | undefined
}

export interface ISyncService {
	ensureTaskSync(taskId: string, cwd: string): Promise<ITaskSyncContext>
	shutdown(): void | Promise<void>
	getDebugState(): SyncServiceDebugState
}

export interface ITaskSyncContext {
	createSessionManager(sessionId: string): ISyncManager
	getCollection(): ArtifactCollectionLike | undefined
	getTaskSlug(): string | null
}

export interface SyncServiceDebugState {
	activeTaskIds: string[]
	registeredTaskIds: string[]
	pendingTaskIds: string[]
}
