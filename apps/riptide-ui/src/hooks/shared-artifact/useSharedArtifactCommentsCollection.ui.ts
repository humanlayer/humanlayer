import { opaque } from '@humanlayer/ui/effect-ui/opaque'

import type { createSharedArtifactCommentsCollection } from './useSharedArtifactCommentsCollection'

export type SharedArtifactCommentsCollection = ReturnType<typeof createSharedArtifactCommentsCollection>

// `useSharedArtifactCommentsCollection({ artifactId, shareKey })` for an owner component. The Model holds
//   collection: SharedArtifactCommentsCollectionSchema, from `init: () => ({ collection: createSharedArtifactCommentsCollection({ artifactId, shareKey }) })`
// and the owner keeps it alive for as long as it is shown with
//   Subscription.make('shared-artifact-comments-collection', collectionLeaseStream(model.collection))
// (`collectionLeaseStream` is in `useSharedArtifactCollection.ui.ts`).
export const SharedArtifactCommentsCollectionSchema = opaque<SharedArtifactCommentsCollection>()
