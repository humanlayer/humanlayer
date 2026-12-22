import type {
	SharedFolderInstructions,
	TaskFile,
	UploadOperation,
	UploadResult,
} from '@humanlayer/session-sdk-artifacts'

import type { ArtifactCollectionLike } from '@/collections/types'

import type { FolderComparison } from './task-folder/compare-folder'
import type { Move } from './task-folder/diff-folder'
import type { SharedFolder, SharedFolderReport } from './task-folder/shared-folders'
import type { AppliedChanges, ScanContext, TrashedFile } from './task-folder/task-folder'
import type { UploadFailureNotices } from './upload-failure-notices'

/** What a scan did to match the agent's moves and deletes. */
export interface FolderChangesResult extends AppliedChanges {
	/** Why the cloud still has the files as they were. */
	readonly failure?: { readonly reason: string; readonly willRetry: boolean }
}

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
	/**
	 * Says that the agent runs a command, under any ID that its tool calls don't share. No scan of the
	 * task's folder moves or deletes anything in the cloud until it ended.
	 */
	commandStarted(id: string): void
	/** Say this before the scan that follows the command, however the command ended. Returns whether it was still running. */
	commandEnded(id: string): boolean
	/** For when the session ends or is interrupted, so that nobody may hear of the end of its commands. */
	allCommandsEnded(): void
	/** Runs a scan of the task's folder after those before it, and tries again to download missing files. */
	scan<Result>(run: () => Promise<Result>): Promise<Result>
	/** Whether a file is in a folder of another task. It is read-only here, and never uploaded. */
	isInSharedFolder(fileName: string): boolean
	/** The folder that such a file is in. Undefined until the cloud said where it comes from. */
	sharedFolderOf(fileName: string): SharedFolder | undefined
	/**
	 * Undoes what agents did in shared folders, and says what that was. A scan passes its names, and then
	 * this task's files that were moved into one go back too. Never rejects.
	 */
	restoreSharedFolders(listNames?: ScanContext['listNames']): Promise<SharedFolderReport>
	/**
	 * What the agent moved and deleted in the task's folder. Undefined when nobody can say, and then the
	 * scan only uploads. A move that the agent named counts even if it edited the file too. Never rejects.
	 */
	compareFolder(
		listNames: ScanContext['listNames'],
		named?: readonly Pick<Move, 'from' | 'to'>[],
	): Promise<FolderComparison | undefined>
	/** Makes the same moves and deletes in the cloud, after the scan uploaded the other files. Never rejects. */
	applyFolderChanges(
		found: FolderComparison,
		scan: Pick<ScanContext, 'listNames'> & {
			readonly failedUploads: ReadonlySet<string>
			readonly signal?: AbortSignal
		},
	): Promise<FolderChangesResult>
	getCollection(): ArtifactCollectionLike | undefined
	/** What this session's agent heard about failures, so that every hook and scan tells it once. */
	readonly notices: UploadFailureNotices
	/**
	 * The agent's edits that rows from the cloud put in the trash since any session of the task last
	 * asked. Ask only when the agent gets the answer.
	 */
	takeTrashed(): readonly TrashedFile[]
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
	/** The folders that other tasks share with this one, as far as this host knows them. */
	getSharedFolders(): SharedFolderInstructions[]
	/** Whether comments and links follow a file that an agent moves. */
	canMoveArtifacts(): boolean
	getCollection(): ArtifactCollectionLike | undefined
	getTaskSlug(): string | null
}

export interface SyncServiceDebugState {
	activeTaskIds: string[]
	registeredTaskIds: string[]
	pendingTaskIds: string[]
}
