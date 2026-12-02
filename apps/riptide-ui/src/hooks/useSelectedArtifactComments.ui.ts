import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { partitionCommentRowsByRootFormat } from '@humanlayer/ui/lib/artifact-comment-format'
import type { MarkdownBlockContext } from '@humanlayer/ui/lib/comment-utils'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

import { artifactContentStream } from './live-queries/useArtifactContent.ui'

export interface ThreadInput {
	markdownContext?: MarkdownBlockContext | null
	rootComment: {
		id: string
		contentText: string
		isResolved: boolean
		createdByUserId: string
	}
	replies: Array<{
		id: string
		contentText: string
		isResolved: boolean
		createdByUserId: string
	}>
}

export interface SelectedArtifactCommentsResult {
	unresolvedThreads: ThreadInput[]
	unresolvedCount: number
	artifactFilename: string | null
	artifactId: string | null
}

// `useSelectedArtifactComments()` as three Subscriptions and one pure function. The owner's Model holds
// `selectedArtifactId: string | null` (initially null), `artifactFilename: string | null` (null) and the comment rows
// (`opaque<ReadonlyArray<ArtifactComment>>()`, initially `[]`); `view` calls `selectedArtifactComments` on them.
//   Subscription.make('selected-artifact-id', selectedArtifactIdStream().pipe(Stream.map(ChangedSelectedArtifactId)))
//   Subscription.make('selected-artifact-filename', [id], ([id]) =>
//     selectedArtifactFilenameStream(id).pipe(Stream.map(ChangedArtifactFilename)))
//   Subscription.make('selected-artifact-comments', [id], ([id]) =>
//     selectedArtifactCommentRowsStream(id).pipe(Stream.map(ChangedArtifactCommentRows)))

// `useArtifactViewerStore().selectedArtifactId`.
export const selectedArtifactIdStream = (): Stream.Stream<string | null> =>
	zustandStream(useArtifactViewerStore, (state) => state.selectedArtifactId)

// The selected artifact's file name (`useArtifactContent(selectedArtifactId).artifact?.file_name`), null while none.
export const selectedArtifactFilenameStream = (selectedArtifactId: string | null): Stream.Stream<string | null> =>
	artifactContentStream(selectedArtifactId).pipe(Stream.map(({ artifact }) => artifact?.file_name ?? null))

// The comment rows of the selected artifact; empty while none is selected.
export const selectedArtifactCommentRowsStream = (
	selectedArtifactId: string | null,
): Stream.Stream<ReadonlyArray<ArtifactComment>> =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) =>
		selectedArtifactId
			? q
					.from({ comments: artifactCommentsCollection })
					.where(({ comments }) => eq(comments.artifact_id, selectedArtifactId))
			: undefined,
	).pipe(
		// SAFETY: the sync collection's rows are artifact comments, as the hook cast them.
		Stream.map((read) => (read.data ?? []) as ArtifactComment[]),
	)

// V1 adapter boundary: only legacy/null-anchor threads participate; V2-anchored roots and their replies belong to the V2 viewer.
const unresolvedLegacyComments = (rows: ReadonlyArray<ArtifactComment>): ArtifactComment[] =>
	partitionCommentRowsByRootFormat([...rows]).legacy.filter((comment) => !comment.is_deleted && !comment.is_resolved)

const unresolvedThreadsOf = (unresolvedComments: ReadonlyArray<ArtifactComment>): ThreadInput[] =>
	unresolvedComments
		.filter((comment) => !comment.reply_to_comment_id)
		.map((root) => ({
			markdownContext:
				root.commented_upon_block_text || root.previous_block_text || root.next_block_text
					? {
							previousMarkdown: root.previous_block_text,
							currentMarkdown: root.commented_upon_block_text,
							nextMarkdown: root.next_block_text,
						}
					: null,
			rootComment: {
				id: root.id,
				contentText: root.content_text,
				isResolved: root.is_resolved,
				createdByUserId: root.created_by_user_id,
			},
			replies: unresolvedComments
				.filter((comment) => comment.reply_to_comment_id === root.id)
				.map((reply) => ({
					id: reply.id,
					contentText: reply.content_text,
					isResolved: reply.is_resolved,
					createdByUserId: reply.created_by_user_id,
				})),
		}))

// What the hook returned, from what the Subscriptions delivered.
export const selectedArtifactComments = (input: {
	readonly selectedArtifactId: string | null
	readonly artifactFilename: string | null
	readonly rows: ReadonlyArray<ArtifactComment>
}): SelectedArtifactCommentsResult => {
	const unresolved = unresolvedLegacyComments(input.rows)
	return {
		unresolvedThreads: unresolvedThreadsOf(unresolved),
		unresolvedCount: unresolved.length,
		artifactFilename: input.artifactFilename,
		artifactId: input.selectedArtifactId,
	}
}
