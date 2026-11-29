import type { CreateDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/create'
import type { DeleteDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/delete'
import type { EditDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/edit'
import type { ReplyDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/reply'
import type { ResolveDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/resolve'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { createDiffCommentActions } from '@/actions/diff-comments'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import type { UserInfoState } from '@/hooks/useUserInfo.ui'

// `useDiffCommentActions(resourceOwnerUserId)` as Command bodies, returning what the hook's callbacks resolved to.
// Hold `userInfoStream()` in the Model and pass what the hook read from `useUserInfo()` in as `user`. `create`, `reply` and
// `edit` resolve to whether the write persisted (false without an identity, as the hook returned); the rest resolve to void.
export type DiffCommentUser = Pick<UserInfoState, 'dbOrganizationId' | 'userId'>

const diffCommentActions = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	return createDiffCommentActions(
		// SAFETY: electric and query collections expose the same mutation surface.
		sync.diffCommentsCollection as Parameters<typeof createDiffCommentActions>[0],
		{ diffComments: readApi().client.diffComments },
		syncInternal.confirmTx.diffComments,
	)
}

const identityOf = (user: DiffCommentUser, resourceOwnerUserId: string) => {
	const { dbOrganizationId, userId } = user
	if (!dbOrganizationId || !userId || !resourceOwnerUserId) {
		return undefined
	}
	return { organizationId: dbOrganizationId, createdByUserId: userId, resourceOwnerUserId }
}

const settled = (
	write: () => PromiseLike<unknown>,
	messages: { readonly success: string; readonly failure: string },
): Effect.Effect<boolean> =>
	Effect.tryPromise(write).pipe(
		Effect.match({
			onSuccess: () => {
				toast.success(messages.success)
				return true
			},
			onFailure: () => {
				toast.error(messages.failure)
				return false
			},
		}),
	)

export const createDiffCommentWrite = (
	user: DiffCommentUser,
	resourceOwnerUserId: string,
	input: CreateDiffCommentInput,
): Effect.Effect<boolean> =>
	Effect.suspend(() => {
		const identity = identityOf(user, resourceOwnerUserId)
		if (!identity) {
			return Effect.succeed(false)
		}
		return settled(
			() => diffCommentActions().create({ ...input, ...identity, id: input.id ?? uuidv7() }).isPersisted.promise,
			{ success: 'Comment added', failure: 'Could not add comment' },
		)
	})

export const replyDiffCommentWrite = (
	user: DiffCommentUser,
	resourceOwnerUserId: string,
	input: ReplyDiffCommentInput,
): Effect.Effect<boolean> =>
	Effect.suspend(() => {
		const identity = identityOf(user, resourceOwnerUserId)
		if (!identity) {
			return Effect.succeed(false)
		}
		return settled(
			() => diffCommentActions().reply({ ...input, ...identity, id: input.id ?? uuidv7() }).isPersisted.promise,
			{ success: 'Reply added', failure: 'Could not add reply' },
		)
	})

export const editDiffCommentWrite = (input: EditDiffCommentInput): Effect.Effect<boolean> =>
	settled(() => diffCommentActions().edit(input).isPersisted.promise, {
		success: 'Comment updated',
		failure: 'Could not update comment',
	})

export const removeDiffCommentWrite = (input: DeleteDiffCommentInput): Effect.Effect<void> =>
	settled(() => diffCommentActions().remove(input).isPersisted.promise, {
		success: 'Comment deleted',
		failure: 'Could not delete comment',
	}).pipe(Effect.asVoid)

// `resolvedByUserId` only seeds the optimistic row; the server sets the real resolver, so a missing userId never blocks it.
export const resolveDiffCommentWrite = (user: DiffCommentUser, input: ResolveDiffCommentInput): Effect.Effect<void> =>
	settled(
		() => diffCommentActions().resolve({ ...input, resolvedByUserId: user.userId ?? null }).isPersisted.promise,
		{
			success: input.isResolved ? 'Thread resolved' : 'Thread reopened',
			failure: input.isResolved ? 'Could not resolve thread' : 'Could not reopen thread',
		},
	).pipe(Effect.asVoid)

export const deliverDiffThreadPlaceholder = (): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.info('Agent delivery is added in Phase 5')
	})

export const deliverAllDiffThreadsPlaceholder = deliverDiffThreadPlaceholder
