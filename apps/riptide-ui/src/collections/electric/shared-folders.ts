import { sharedFolderSelectSchema } from '@humanlayer/db/tables/shared-folders'
import { type CollectionHealthTracker, createBrowserElectricCollection, type SyncVersion } from '@humanlayer/sync'
import * as Sentry from '@sentry/react'
import { BTreeIndex } from '@tanstack/db'

import { VITE_PUBLIC_SYNC_ORIGIN } from '@/collections/config'
import { logger } from '@/lib/logger'

const sharedFoldersCollectionBuilder = createBrowserElectricCollection({
	schema: sharedFolderSelectSchema,
	routePath: '/shared-folders',
	collectionName: 'sharedFolders',
	indexes: [{ field: (row) => row.task_id, name: 'task_id', indexType: BTreeIndex }],
})

export const createSharedFoldersCollection = sharedFoldersCollectionBuilder.create

export type SharedFoldersCollection = ReturnType<typeof createSharedFoldersCollection>

export const getSharedFoldersCollection = (
	userId: string | null,
	organizationId: string | null,
	tokenFetcher: () => Promise<string>,
	isLoading: boolean,
	tracker: CollectionHealthTracker,
	syncVersion: SyncVersion = 2,
) =>
	sharedFoldersCollectionBuilder.get(
		userId,
		organizationId,
		{
			syncOrigin: VITE_PUBLIC_SYNC_ORIGIN,
			tokenFetcher,
			shouldRetryOnFailure: !isLoading,
			tracker,
			syncVersion,
			logger,
			captureException: (error, { tags }) => Sentry.captureException(error, { tags }),
		},
		isLoading,
	)
