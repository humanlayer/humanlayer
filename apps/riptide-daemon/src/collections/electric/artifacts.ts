import { type Artifact, artifactSelectSchema } from '@humanlayer/db/tables/artifacts'
import { createElectricSyncErrorHandler } from '@humanlayer/sync'
import { BasicIndex, createCollection, createLiveQueryCollection } from '@tanstack/db'
import { electricCollectionOptions } from '@tanstack/electric-db-collection'

import { Sentry } from '@/instrument'
import logger from '@/logger'

import { DEFAULT_BACKOFF_OPTIONS } from '../types'

// Re-export Artifact type for use in query/artifacts.ts
export type { Artifact }

// Types are derived from function return type to avoid issues with 0.6.x virtual props
export type ArtifactsCollectionResult = ReturnType<typeof createArtifactsCollection>
export type ArtifactsCollection = ArtifactsCollectionResult['collection']

/**
 * Create a new artifacts collection for a specific task.
 * Uses the /v1/tasks/:taskId/artifacts endpoint with daemon authentication.
 *
 * It only reads. The disk follows this collection, so an unsaved change here would reach the files,
 * and undoing one after a failed upload would look like a delete. Saves call the API directly.
 *
 * @param syncOrigin - The Electric sync origin URL
 * @param token - The daemon authentication token
 * @param taskId - The task identifier for scoping artifacts
 */
export function createArtifactsCollection(syncOrigin: string, token: string, taskId: string) {
	logger.debug({ taskId }, 'Initializing artifacts electric collection for task')
	const artifactsElectricCollection = createCollection(
		electricCollectionOptions({
			schema: artifactSelectSchema,
			shapeOptions: {
				url: `${syncOrigin}/v1/tasks/${taskId}/artifacts`,
				subsetMethod: 'POST',
				headers: {
					'x-daemon-authorization': token,
				},
				onError: createElectricSyncErrorHandler({
					collectionName: 'artifacts',
					shouldRetryOnFailure: true,
					logger,
					captureException: (error, { tags }) => Sentry.captureException(error, { tags }),
				}),
				backoffOptions: DEFAULT_BACKOFF_OPTIONS,
			},
			autoIndex: 'eager',
			defaultIndexType: BasicIndex,
			getKey: (item) => item.id,
			syncMode: 'on-demand',
			startSync: true, // Start sync immediately — don't wait for first subscriber
		}),
	)
	logger.debug({ taskId }, 'Artifacts electric collection initialized')

	const collection = createLiveQueryCollection({
		query: (q) => q.from({ artifacts: artifactsElectricCollection }),
		getKey: (item) => item.id,
	})

	return {
		collection,
		cleanup: async () => {
			await collection.cleanup()
			await artifactsElectricCollection.cleanup()
		},
	}
}
