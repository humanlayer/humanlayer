import type { TaskFile, UploadOperation, UploadResult } from '@humanlayer/session-sdk-artifacts'

import type { ArtifactCollectionLike } from '@/collections/types'

/** Uploads for one session. They never change the file. */
export interface ISyncManager {
	/**
	 * Sends a file as it is on disk. With the tool call behind it, the file is sent even if the cloud
	 * has its content, because the API logs the call and checks a design's open questions. Never rejects.
	 */
	send(file: TaskFile, operation?: UploadOperation): Promise<UploadResult>
	/**
	 * The artifact that already holds this file's content, or undefined when the file has something
	 * to upload. A newer version in the cloud doesn't count: the file is out of date, not edited.
	 */
	findSaved(fileName: string, filePath: string): Promise<{ artifactId: string; hash: string } | undefined>
	/** Runs a scan of the task's folder after those before it, and tries again to download missing files. */
	scan<Result>(run: () => Promise<Result>): Promise<Result>
	getCollection(): ArtifactCollectionLike | undefined
}

export interface ISyncService {
	/** Gives a task's sync, and starts it the first time. If that failed before, `isNewSession` tries again. */
	ensureTaskSync(taskId: string, cwd: string, options?: { isNewSession?: boolean }): Promise<ITaskSyncContext>
	shutdown(): void | Promise<void>
	getDebugState(): SyncServiceDebugState
}

export interface ITaskSyncContext {
	createSessionManager(sessionId: string): ISyncManager
	/**
	 * Files in the cloud whose newest version isn't on this host. Waits a few seconds for downloads
	 * that just started, and tries the ones that failed before again in the background.
	 */
	findMissingFiles(): Promise<string[]>
	getCollection(): ArtifactCollectionLike | undefined
	getTaskSlug(): string | null
}

export interface SyncServiceDebugState {
	activeTaskIds: string[]
	registeredTaskIds: string[]
	pendingTaskIds: string[]
}
