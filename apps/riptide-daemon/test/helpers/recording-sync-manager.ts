import type { TaskFile, UploadOperation, UploadResult } from '@humanlayer/session-sdk-artifacts'

import type { ISyncManager, ITaskSyncContext } from '@/lib/sync-service'

type SentFile = TaskFile & { operation: UploadOperation | undefined }

/** A sync manager that only records what it was asked to send. Tests of the sync itself use createFolderSyncManager. */
export function createRecordingSyncManager(
	answer: (file: SentFile) => UploadResult = () => ({
		status: 'saved',
		artifactId: 'mock-artifact-id',
		isStale: false,
	}),
): ISyncManager & { sent: SentFile[] } {
	const sent: SentFile[] = []
	return {
		sent,
		send: async (file, operation) => {
			const sentFile = { ...file, operation }
			sent.push(sentFile)
			return answer(sentFile)
		},
		findSaved: async () => undefined,
		scan: (run) => run(),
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
		getCollection: () => undefined,
		getTaskSlug: () => null,
	}
}
