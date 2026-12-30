import { artifactSelectSchema } from '@humanlayer/db/tables/artifacts'
import { sharedFolderSelectSchema } from '@humanlayer/db/tables/shared-folders'
import { createElectricSyncErrorHandler } from '@humanlayer/sync'
import { createCollection } from '@tanstack/db'
import { electricCollectionOptions } from '@tanstack/electric-db-collection'

import { Sentry } from '@/instrument'
import logger from '@/logger'

import { DEFAULT_BACKOFF_OPTIONS } from '../types'

/**
 * Both collections here sync eagerly, unlike the others. Files disappear from the disk when they
 * aren't in a collection, so it has to say when it has everything. An eager collection is ready only
 * once the server said that nothing is left to send. An on-demand one is also ready after an error.
 */
const syncEagerly = { syncMode: 'eager', startSync: true } as const

const shapeOptions = (name: string, url: string, token: string) => ({
	url,
	subsetMethod: 'POST' as const,
	headers: { 'x-daemon-authorization': token },
	onError: createElectricSyncErrorHandler({
		collectionName: name,
		shouldRetryOnFailure: true,
		logger,
		captureException: (error, { tags }) => Sentry.captureException(error, { tags }),
	}),
	backoffOptions: DEFAULT_BACKOFF_OPTIONS,
})

/** The folders that other tasks share with this one. */
export function createSharedFoldersCollection(syncOrigin: string, token: string, taskId: string) {
	return createCollection(
		electricCollectionOptions({
			schema: sharedFolderSelectSchema,
			shapeOptions: shapeOptions('shared-folders', `${syncOrigin}/v1/tasks/${taskId}/shared-folders`, token),
			getKey: (item) => item.id,
			...syncEagerly,
		}),
	)
}

/** The artifacts in one folder of a task. Empty for a user who can't open that task. */
export function createFolderArtifactsCollection(syncOrigin: string, token: string, taskId: string, path: string) {
	return createCollection(
		electricCollectionOptions({
			schema: artifactSelectSchema,
			shapeOptions: shapeOptions(
				'shared-folder-artifacts',
				`${syncOrigin}/v1/tasks/${taskId}/artifacts?path=${encodeURIComponent(path)}`,
				token,
			),
			getKey: (item) => item.id,
			...syncEagerly,
		}),
	)
}
