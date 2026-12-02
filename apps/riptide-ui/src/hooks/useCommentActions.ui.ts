import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { uuidv7 } from 'uuidv7'

import { createCommentActions } from '@/actions/comments'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'

import type { UserInfoState } from './useUserInfo.ui'

export interface CommentMutationScope {
	artifactId: string
	taskId: string
	resourceOwnerUserId: string
}

export interface CommentAnchor {
	commentedUponBlockText: string
	previousBlockText: string | null
	nextBlockText: string | null
}

export interface CreateCommentInput extends CommentMutationScope {
	contentText: string
	contentJson?: string
	anchor?: CommentAnchor
	replyToCommentId?: string
}

// What the hook read from `useUserInfo()`: hold `userInfoStream()` in the Model and pass it in.
export type CommentUser = Pick<UserInfoState, 'dbOrganizationId' | 'userId'>

const commentActions = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useCommentActions must be used within a SyncProvider')
	}
	return createCommentActions(
		sync.artifactCommentsCollection,
		{ comments: readApi().client.comments },
		syncInternal.confirmTx.artifactComments,
	)
}

// `useCommentActions()`, as Command bodies. `createComment` and `replyComment` resolve to false when the user's
// organization is not known yet, as the hook returned false.
export const createComment = (
	user: CommentUser,
	{ artifactId, taskId, resourceOwnerUserId, contentText, contentJson, anchor, replyToCommentId }: CreateCommentInput,
): Effect.Effect<boolean> =>
	Effect.sync(() => {
		const { dbOrganizationId, userId } = user
		if (!dbOrganizationId || !userId) {
			return false
		}
		const baseInput = {
			id: uuidv7(),
			organizationId: dbOrganizationId,
			resourceOwnerUserId,
			taskId,
			createdByUserId: userId,
			artifactId,
			contentText,
			contentJson: contentJson ?? undefined,
		}
		commentActions().createComment(
			replyToCommentId
				? { ...baseInput, replyToCommentId }
				: {
						...baseInput,
						commentedUponBlockText: anchor?.commentedUponBlockText,
						previousBlockText: anchor?.previousBlockText,
						nextBlockText: anchor?.nextBlockText,
					},
		)
		return true
	})

export const replyComment = (
	user: CommentUser,
	scope: CommentMutationScope,
	replyToCommentId: string,
	contentText: string,
	contentJson?: string,
): Effect.Effect<boolean> => createComment(user, { ...scope, contentText, contentJson, replyToCommentId })

export const deleteComment = (commentId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		void commentActions().deleteComment({ commentId })
	})

export const editComment = (commentId: string, contentText: string, contentJson: string): Effect.Effect<void> =>
	Effect.sync(() => {
		commentActions().editComment({ commentId, contentText, contentJson })
	})

export const resolveComment = (commentId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		commentActions().resolveComment({ commentId, isResolved: true })
	})

export const unresolveComment = (commentId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		commentActions().resolveComment({ commentId, isResolved: false })
	})

export const resolveAllComments = (artifactId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		commentActions().resolveAllComments({ artifactId })
	})
