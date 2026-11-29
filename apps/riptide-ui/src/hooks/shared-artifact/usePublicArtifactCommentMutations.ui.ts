import type {
	ArtifactCommentPersistence,
	ArtifactCommentProjectionRow,
	CreateV2CommentInput,
	CreateV2ReplyInput,
} from '@humanlayer/ui/artifact-viewer-v2'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import { readApi } from '@/effect-ui/query.ui'

import type { GuestArtifactIdentity } from './useGuestArtifactIdentity'
import {
	type CommentWriteTarget,
	optimisticCommentRow,
	type Options,
	writePublicComment,
} from './usePublicArtifactCommentMutations'

export interface PublicArtifactCommentMutations {
	/** The hook's `persistence`: hand it to the viewer's review as it was. */
	readonly persistence: ArtifactCommentPersistence
	/** The hook's `optimisticRows` now. */
	readonly optimisticRows: () => readonly ArtifactCommentProjectionRow[]
	readonly subscribe: (changed: () => void) => () => void
}

// `usePublicArtifactCommentMutations(options)` for an owner component, which creates it once, in `init`:
//   mutations: opaque<PublicArtifactCommentMutations>(), from `init: () => ({ mutations: createPublicArtifactCommentMutations(() => options) })`
// (one per instance, as the hook's `useState`s were; re-key the owner when `artifactId` or `shareKey` change). The owner follows the
// rows with `Subscription.make('optimistic-comment-rows', optimisticCommentRowsStream(model.mutations).pipe(Stream.map(toMessage)))`,
// puts `[...commentRows, ...optimisticRows]` into the review, and gives the viewer `mutations.persistence`.
// `readOptions` is read each time a comment is written, so what it returns is the latest `requireGuestIdentity`,
// `rememberGuestIdentity` and `onConfirmed` the owner has (the hook took them from its latest render); the API client is read
// from the bridged one then too.
export const createPublicArtifactCommentMutations = (readOptions: () => Options): PublicArtifactCommentMutations => {
	let optimisticRows: readonly ArtifactCommentProjectionRow[] = []
	const listeners = new Set<() => void>()
	const setOptimisticRows = (next: readonly ArtifactCommentProjectionRow[]) => {
		optimisticRows = next
		for (const listener of listeners) {
			listener()
		}
	}

	const addOptimistic = (input: CreateV2CommentInput | CreateV2ReplyInput, guest: GuestArtifactIdentity) => {
		const row = optimisticCommentRow(readOptions().artifactId, input, guest)
		setOptimisticRows([...optimisticRows, row])
		return () => setOptimisticRows(optimisticRows.filter((candidate) => candidate.id !== row.id))
	}

	const write = (input: CreateV2CommentInput | CreateV2ReplyInput, target: CommentWriteTarget) =>
		writePublicComment({ client: readApi().client, options: readOptions(), addOptimistic }, input, target)

	return {
		persistence: {
			async createComment(input: CreateV2CommentInput) {
				return write(input, { anchorJson: input.anchorJson, contentJson: input.contentJson })
			},
			async createReply(input: CreateV2ReplyInput) {
				return write(input, { rootCommentId: input.rootCommentId })
			},
			// Public commenters cannot delete; they undo through the toast instead.
			deleteComment() {},
			resolveComment() {},
		},
		optimisticRows: () => optimisticRows,
		subscribe: (changed) => {
			listeners.add(changed)
			return () => {
				listeners.delete(changed)
			}
		},
	}
}

// The hook's `optimisticRows`: the rows now, then after each change.
export const optimisticCommentRowsStream = (
	mutations: PublicArtifactCommentMutations,
): Stream.Stream<readonly ArtifactCommentProjectionRow[]> =>
	storeStream({ subscribe: mutations.subscribe, read: mutations.optimisticRows })
