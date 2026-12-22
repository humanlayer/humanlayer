import type { TaskFile, UploadOperation, UploadResult } from '@humanlayer/session-sdk-artifacts'

import type { ISyncManager, ITaskSyncContext } from '@/lib/sync-service'
import { createUploadFailureNotices } from '@/lib/upload-failure-notices'

type SentFile = TaskFile & { operation: UploadOperation | undefined }

/** A sync manager that only records what it was asked to send. Tests of the sync itself use createFolderSyncManager. */
export function createRecordingSyncManager(
	answer: (file: SentFile) => UploadResult = () => ({
		status: 'saved',
		artifactId: 'mock-artifact-id',
		isStale: false,
	}),
): ISyncManager & { sent: SentFile[]; heard: string[] } {
	const sent: SentFile[] = []
	/** The commands that started and ended, and the scans, in order. */
	const heard: string[] = []
	return {
		sent,
		heard,
		commandStarted: (id) => void heard.push(`${id} started`),
		commandEnded: (id) => heard.push(`${id} ended`) > 0,
		allCommandsEnded: () => void heard.push('all ended'),
		send: async (file, operation) => {
			const sentFile = { ...file, operation }
			sent.push(sentFile)
			return answer(sentFile)
		},
		findSaved: async () => undefined,
		scan: (run) => {
			heard.push('scan')
			return run()
		},
		compareFolder: async () => undefined,
		applyFolderChanges: async () => ({ moved: [], postponed: [] }),
		getCollection: () => undefined,
		notices: createUploadFailureNotices(),
		takeTrashed: () => [],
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
