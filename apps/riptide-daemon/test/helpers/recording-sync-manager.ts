import type { TaskFile, UploadOperation, UploadResult } from '@humanlayer/session-sdk-artifacts'

import type { ISyncManager, ITaskSyncContext } from '@/lib/sync-service'
import type { SharedFolder } from '@/lib/task-folder/shared-folders'

type SentFile = TaskFile & { operation: UploadOperation | undefined }

/** A sync manager that only records what it was asked to send. Tests of the sync itself use createFolderSyncManager. */
export function createRecordingSyncManager(
	answer: (file: SentFile) => UploadResult = () => ({
		status: 'saved',
		artifactId: 'mock-artifact-id',
		isStale: false,
	}),
	/** A folder of another task. An agent's change to any file in it is undone. */
	sharedFolder?: SharedFolder,
): ISyncManager & { sent: SentFile[] } {
	const sent: SentFile[] = []
	const isInSharedFolder = (fileName: string) =>
		sharedFolder !== undefined && fileName.startsWith(`${sharedFolder.name}/`)
	return {
		sent,
		send: async (file, operation) => {
			const sentFile = { ...file, operation }
			sent.push(sentFile)
			return answer(sentFile)
		},
		findSaved: async () => undefined,
		scan: (run) => run(),
		isInSharedFolder,
		sharedFolderOf: (fileName) => (isInSharedFolder(fileName) ? sharedFolder : undefined),
		restoreSharedFolders: async () => ({ undone: [], movedBack: [], localOnly: [] }),
		compareFolder: async () => undefined,
		applyFolderChanges: async () => ({ moved: [], deleted: [], postponed: [] }),
		getCollection: () => undefined,
	}
}

/** The sync of a task with nothing in it. */
export function createEmptyTaskSync(manager: ISyncManager = createRecordingSyncManager()): ITaskSyncContext {
	return {
		createSessionManager: () => manager,
		findMissingFiles: async () => [],
		canMoveArtifacts: () => false,
		getSharedFolders: () => [],
		getCollection: () => undefined,
		getTaskSlug: () => null,
	}
}
