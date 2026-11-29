import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { SharedArtifactCollection } from './useSharedArtifactCollection'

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
