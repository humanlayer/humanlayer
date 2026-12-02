import { publicArtifactSelectSchema } from '@humanlayer/db/tables/artifacts'
import { DEFAULT_BACKOFF_OPTIONS } from '@humanlayer/sync'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import * as Sentry from '@sentry/react'
import { BasicIndex, createCollection } from '@tanstack/db'
import { electricCollectionOptions } from '@tanstack/electric-db-collection'
import type { Stream } from 'effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { VITE_PUBLIC_SYNC_ORIGIN } from '@/collections/config'
import { logger } from '@/lib/logger'

export const ElectricFetchError = Schema.Struct({
	name: Schema.Literal('FetchError'),
	status: Schema.Finite,
	url: Schema.String,
})

export function createSharedArtifactCollection(input: { artifactId: string; shareKey: string }) {
	return createCollection(
		electricCollectionOptions({
			schema: publicArtifactSelectSchema,
			shapeOptions: {
				url: `${VITE_PUBLIC_SYNC_ORIGIN}/v1/shared/artifacts/${input.artifactId}`,
				subsetMethod: 'POST',
				headers: { 'x-share-key': input.shareKey },
				onError: (error) => {
					const fetchError = Option.getOrUndefined(Schema.decodeUnknownOption(ElectricFetchError)(error))
					if (fetchError && [401, 403, 404].includes(fetchError.status)) return
					if (fetchError?.status === 409) return {}
					const failure = Predicate.isError(error)
						? error
						: new Error('Could not synchronize the shared artifact', { cause: error })
					logger.error('Shared artifact synchronization failed', error)
					Sentry.captureException(failure, { tags: { collection: 'shared-artifact' } })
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

export type SharedArtifactCollection = ReturnType<typeof createSharedArtifactCollection>

// `useSharedArtifactCollection({ artifactId, shareKey })` for an owner component. The Model holds
//   collection: SharedArtifactCollectionSchema, from `init: () => ({ collection: createSharedArtifactCollection({ artifactId, shareKey }) })`
// (the hook's `useState` initialiser: one collection per instance; re-key the owner when the ids change) and the owner
// keeps the collection alive for as long as it is shown with
//   Subscription.make('shared-artifact-collection', collectionLeaseStream(model.collection))
export const SharedArtifactCollectionSchema = opaque<SharedArtifactCollection>()

// How many leases each collection holds right now.
const leases = new WeakMap<object, number>()

// While declared, the collection is in use. When the last lease ends it is cleaned up after a microtask, unless a new
// lease began meanwhile (a remount in the same tick keeps it, as the hook's mounted ref did).
export const collectionLeaseStream = (collection: { readonly cleanup: () => Promise<void> }): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			leases.set(collection, (leases.get(collection) ?? 0) + 1)
			return () => {
				leases.set(collection, (leases.get(collection) ?? 1) - 1)
				queueMicrotask(() => {
					if ((leases.get(collection) ?? 0) === 0) {
						void collection.cleanup()
					}
				})
			}
		},
	})
