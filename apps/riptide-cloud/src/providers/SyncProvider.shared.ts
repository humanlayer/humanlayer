import { CollectionHealthTracker } from '@humanlayer/sync'

import type { getArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import type { getArtifactsCollection } from '@/collections/electric/artifacts'
import type { getArtifactsMetadataCollection } from '@/collections/electric/artifacts-metadata'
import type { getSessionsCollection } from '@/collections/electric/sessions'
import type { getTasksCollection } from '@/collections/electric/tasks'
import type { getQueryArtifactCommentsCollection } from '@/collections/query/artifact-comments'
import type { getQueryArtifactsCollection } from '@/collections/query/artifacts'
import type { getQueryArtifactsMetadataCollection } from '@/collections/query/artifacts-metadata'
import type { getQuerySessionsCollection } from '@/collections/query/sessions'
import type { getQueryTasksCollection } from '@/collections/query/tasks'

// The sync provider's context values, free of React so ports and the provider's eventual port can share them.

export type SyncContextValue = {
	artifactCommentsCollection:
		| ReturnType<typeof getArtifactCommentsCollection>
		| ReturnType<typeof getQueryArtifactCommentsCollection>
	artifactsCollection: ReturnType<typeof getArtifactsCollection> | ReturnType<typeof getQueryArtifactsCollection>
	artifactsMetadataCollection:
		| ReturnType<typeof getArtifactsMetadataCollection>
		| ReturnType<typeof getQueryArtifactsMetadataCollection>
	sessionsCollection: ReturnType<typeof getSessionsCollection> | ReturnType<typeof getQuerySessionsCollection>
	tasksCollection: ReturnType<typeof getTasksCollection> | ReturnType<typeof getQueryTasksCollection>
}

/** Per-collection confirmTx function: awaits sync after a write operation. */
export type ConfirmTxFn = (txId: string | number) => Promise<void>

export type SyncInternalContextValue = {
	tracker: CollectionHealthTracker
	modes: Record<string, 'electric' | 'query'>
	confirmTx: {
		sessions: ConfirmTxFn
		tasks: ConfirmTxFn
		artifactComments: ConfirmTxFn
		artifacts: ConfirmTxFn
		artifactsMetadata: ConfirmTxFn
	}
}

// Tracker singleton (stable across re-renders)
export const tracker = new CollectionHealthTracker({
	collections: ['artifactComments', 'artifacts', 'artifactsMetadata', 'sessions', 'tasks'],
})
