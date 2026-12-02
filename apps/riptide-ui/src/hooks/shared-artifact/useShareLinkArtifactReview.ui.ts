import type {
	ArtifactCommentPersistence,
	ArtifactCommentProjectionRow,
	CommentProjectionIdentity,
} from '@humanlayer/ui/artifact-viewer-v2'
import { eq } from '@tanstack/db'
import { Effect, type Stream } from 'effect'

import type { ArtifactReview } from '@/components/artifact-viewer-v2/ArtifactViewerV2.ui'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'

import type { GuestArtifactIdentity } from './useGuestArtifactIdentity.ui'
import type { SharedArtifactCommentsCollection } from './useSharedArtifactCommentsCollection.ui'

// `useShareLinkArtifactReview({ artifactId, shareKey })` for an owner component. Re-key the owner when `artifactId` or
// `shareKey` change. The owner composes the hook's parts, each already ported:
//   - the comments collection, guest identity and mutations: `useSharedArtifactCommentsCollection.ui`,
//     `useGuestArtifactIdentity.ui` and `usePublicArtifactCommentMutations.ui` (its `onConfirmed` is `refetchCommentAuthors(...)`);
//   - the comment rows: `Subscription.make('share-link-comments', [artifactId], ([artifactId]) =>
//       shareLinkCommentsStream(model.collection, artifactId).pipe(Stream.map(toMessage)))` (Model: `opaque<ShareLinkCommentsRead>()`);
//   - the authors: `Subscription.make('share-link-authors', [artifactId, shareKey], ([artifactId, shareKey]) =>
//       shareLinkAuthorsStream(artifactId, shareKey).pipe(Stream.map(toMessage)))` (Model: `opaque<QueryObserverResult<...>>()`, its `data` is `authorsData`);
//   - `shareLinkReviewOf(...)` in `view`, which is the hook's `review`, and the identity dialog `{ open: dialogOpen,
//     onSubmit: provideIdentity, onBack: cancelIdentity }` from the owner's own state and messages.

export const shareLinkCommentsStream = (collection: SharedArtifactCommentsCollection, artifactId: string) =>
	liveQueryStream((q) =>
		q.from({ comments: collection }).where(({ comments }) => eq(comments.artifact_id, artifactId)),
	)

export type ShareLinkCommentsRead = Stream.Success<ReturnType<typeof shareLinkCommentsStream>>

const commentAuthorsOptions = (
	api: ReturnType<typeof readApi>,
	input: { readonly artifactId: string; readonly shareKey: string },
) => api.queryClient.public.artifacts.commentAuthors.queryOptions({ input })

// The authors query, without retries, as the hook ran it. The stream emits the query's `data`.
export const shareLinkAuthorsStream = (artifactId: string, shareKey: string) =>
	apiQueryStream((api) => ({
		...commentAuthorsOptions(api, { artifactId, shareKey }),
		retry: false,
	}))

// The hook's `onConfirmed`: `authorsQuery.refetch()`. A Command body or a plain call from the mutations' `readOptions`.
export const refetchCommentAuthors = (artifactId: string, shareKey: string): Promise<unknown> =>
	readQueryClient().refetchQueries({
		queryKey: commentAuthorsOptions(readApi(), { artifactId, shareKey }).queryKey,
		exact: true,
	})

export const refetchCommentAuthorsEffect = (artifactId: string, shareKey: string): Effect.Effect<void> =>
	Effect.promise(() => refetchCommentAuthors(artifactId, shareKey))

// The hook's `review`. `authorsData` is the authors query's `data`; `commentRows` is `read.data` of the comments stream;
// `optimisticRows` and `persistence` come from the public comment mutations.
export const shareLinkReviewOf = (input: {
	readonly commentRows: unknown
	readonly commentsReady: boolean
	readonly authorsData: { readonly authors: readonly ShareLinkAuthor[] } | undefined
	readonly optimisticRows: readonly ArtifactCommentProjectionRow[]
	readonly persistence: ArtifactCommentPersistence
	readonly identity: GuestArtifactIdentity | null
}): ArtifactReview => {
	const authors = new Map<string, CommentProjectionIdentity>(
		(input.authorsData?.authors ?? []).map((author) => [
			author.userId,
			{ displayName: author.displayName, avatarUrl: author.avatarUrl ?? undefined },
		]),
	)
	// SAFETY: the comments collection holds artifact comment projection rows.
	const commentRows = (input.commentRows ?? []) as ArtifactCommentProjectionRow[]
	return {
		rows: [...commentRows, ...input.optimisticRows],
		authors,
		commentsReady: input.commentsReady,
		persistence: input.persistence,
		// No task scope: the server derives it from the share link.
		identity: { userId: input.identity?.anonymousAuthorId },
		currentUserDisplayName: input.identity?.guestName,
		canModeratePublicComments: false,
		delivery: null,
	}
}

export interface ShareLinkAuthor {
	readonly userId: string
	readonly displayName: string
	readonly avatarUrl?: string | null
}
