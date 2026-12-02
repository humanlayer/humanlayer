import { publicArtifactCommentSelectSchema } from '@humanlayer/db/tables/artifact-comments'
import { DEFAULT_BACKOFF_OPTIONS } from '@humanlayer/sync'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import { BasicIndex, createCollection } from '@tanstack/db'
import { electricCollectionOptions } from '@tanstack/electric-db-collection'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { VITE_PUBLIC_SYNC_ORIGIN } from '@/collections/config'
import { logger } from '@/lib/logger'

import { ElectricFetchError } from './useSharedArtifactCollection.ui'

export function createSharedArtifactCommentsCollection(input: { artifactId: string; shareKey: string }) {
	return createCollection(
		electricCollectionOptions({
			schema: publicArtifactCommentSelectSchema,
			shapeOptions: {
				url: `${VITE_PUBLIC_SYNC_ORIGIN}/v1/shared/artifacts/${input.artifactId}/comments`,
				subsetMethod: 'POST',
				headers: { 'x-share-key': input.shareKey },
				onError: (error) => {
					const fetchError = Option.getOrUndefined(Schema.decodeUnknownOption(ElectricFetchError)(error))
					if (fetchError && [401, 403, 404].includes(fetchError.status)) return
					if (fetchError?.status === 409) return {}
					const failure = Predicate.isError(error)
						? error
						: new Error('Could not synchronize shared artifact comments', { cause: error })
					logger.error('Shared artifact comment synchronization failed', error)
					Sentry.captureException(failure, { tags: { collection: 'shared-artifact-comments' } })
				},
				backoffOptions: { ...DEFAULT_BACKOFF_OPTIONS, maxRetries: 3 },
			},
			autoIndex: 'eager',
			defaultIndexType: BasicIndex,
			getKey: (item) => item.id,
			syncMode: 'on-demand',
			startSync: true,
		}),
	)
}

export type SharedArtifactCommentsCollection = ReturnType<typeof createSharedArtifactCommentsCollection>

// `useSharedArtifactCommentsCollection({ artifactId, shareKey })` for an owner component. The Model holds
//   collection: SharedArtifactCommentsCollectionSchema, from `init: () => ({ collection: createSharedArtifactCommentsCollection({ artifactId, shareKey }) })`
// and the owner keeps it alive for as long as it is shown with
//   Subscription.make('shared-artifact-comments-collection', collectionLeaseStream(model.collection))
// (`collectionLeaseStream` is in `useSharedArtifactCollection.ui.ts`).
export const SharedArtifactCommentsCollectionSchema = opaque<SharedArtifactCommentsCollection>()
