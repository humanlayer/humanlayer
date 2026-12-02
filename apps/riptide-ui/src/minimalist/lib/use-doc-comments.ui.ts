import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { Task } from '@humanlayer/db/tables/tasks'
import type { AnchorV2 } from '@humanlayer/ui/artifact-viewer-v2'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import type { ArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { createArtifactCommentV2Actions } from '@/components/artifact-viewer-v2/comments/commentActions'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import type { UserInfoState } from '@/hooks/useUserInfo.ui'
import { memberName } from '@/minimalist/lib/access.ui'
import type { CommentPerson } from '@/minimalist/lib/people'

// `useDocComments(task, artifactId)` as Command bodies. The hook read `useUserInfo()`: hold `userInfoStream()` in the
// Model and pass `docCommentScopeOf(user, task)` to the writes that stamp the task scope. Changes show at once; one that
// fails to save is undone and says so, in a toast through Sonner (`SonnerToastBridge` forwards it to the minimalist
// toast). A comment or reply that fails offers its text back, since the box has closed. The hook's `userId` is
// `user.userId`.
//   Subscription.make('user', userInfoStream().pipe(Stream.map((user) => Message.ChangedUser({ user }))))
//   Subscription.make('members', orgMembersStream().pipe(Stream.map((members) => Message.ChangedMembers({ members }))))

export type DocCommentScope = {
	readonly organizationId: string
	readonly resourceOwnerUserId: string
	readonly taskId: string
	readonly createdByUserId: string
}

// Writes stamp the task scope on the row they show at once; it isn't known until your account loads.
export const docCommentScopeOf = (
	user: Pick<UserInfoState, 'dbOrganizationId' | 'userId'>,
	task: Pick<Task, 'id' | 'resource_owner_user_id'>,
): DocCommentScope | null =>
	user.dbOrganizationId && user.userId
		? {
				organizationId: user.dbOrganizationId,
				resourceOwnerUserId: task.resource_owner_user_id,
				taskId: task.id,
				createdByUserId: user.userId,
			}
		: null

const docCommentActions = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		throw new Error('useDocComments must be used within a SyncProvider')
	}
	return createArtifactCommentV2Actions(
		// SAFETY: the sync context's artifact comments collection is the one the actions are written against.
		sync.artifactCommentsCollection as ArtifactCommentsCollection,
		{ comments: readApi().client.comments },
		syncInternal.confirmTx.artifactComments,
	)
}

const offerText = (message: string, text: string) =>
	toast(message, { action: { label: 'Copy text', onClick: () => void navigator.clipboard.writeText(text) } })

const onFailure = (promise: Promise<unknown>, report: () => void) => void promise.catch(report)

// `create(anchor, text)`: false when your account hasn't loaded, so nothing was saved.
export const createDocComment = (
	scope: DocCommentScope | null,
	input: { readonly artifactId: string; readonly anchor: AnchorV2; readonly text: string },
): Effect.Effect<boolean> =>
	Effect.sync(() => {
		if (!scope) {
			return false
		}
		const saving = docCommentActions().createComment({
			id: uuidv7(),
			artifactId: input.artifactId,
			contentText: input.text,
			anchorJson: input.anchor,
			kind: 'comment',
			...scope,
		})
		onFailure(saving.isPersisted.promise, () => offerText('Could not save the comment.', input.text))
		return true
	})

// `reply(rootId, text)`: replies under a thread's first comment. False when your account hasn't loaded.
export const replyDocComment = (
	scope: DocCommentScope | null,
	input: { readonly artifactId: string; readonly rootId: string; readonly text: string },
): Effect.Effect<boolean> =>
	Effect.sync(() => {
		if (!scope) {
			return false
		}
		const saving = docCommentActions().createReply({
			id: uuidv7(),
			artifactId: input.artifactId,
			rootCommentId: input.rootId,
			contentText: input.text,
			...scope,
		})
		onFailure(saving.isPersisted.promise, () => offerText('Could not save the reply.', input.text))
		return true
	})

export const editDocComment = (commentId: string, text: string): Effect.Effect<void> =>
	Effect.sync(() =>
		onFailure(docCommentActions().editComment({ commentId, contentText: text, contentJson: null }), () =>
			offerText('Could not save the edit. The comment is as it was.', text),
		),
	)

// `remove(comment)`: deleting a thread's first comment deletes its replies too.
export const removeDocComment = (comment: ArtifactComment): Effect.Effect<void> =>
	Effect.sync(() =>
		onFailure(docCommentActions().deleteComment({ commentId: comment.id }), () =>
			toast('Could not delete the comment. It is back.'),
		),
	)

export const setDocCommentResolved = (rootId: string, resolved: boolean): Effect.Effect<void> =>
	Effect.sync(() =>
		onFailure(
			docCommentActions().resolveComment({ commentId: rootId, isResolved: resolved }).isPersisted.promise,
			() => toast(resolved ? 'Could not resolve the thread. It is still open.' : 'Could not reopen the thread.'),
		),
	)

// `resolveSent(rootIds)`: resolves threads the agent was sent. The send worked either way, so a failure only says so.
export const resolveSentDocComments = (artifactId: string, rootIds: readonly string[]): Effect.Effect<void> =>
	Effect.sync(() =>
		onFailure(docCommentActions().resolveBatch({ artifactId, rootCommentIds: [...rootIds] }), () =>
			toast('Sent, but could not resolve the threads. Resolve them here once the agent has read them.'),
		),
	)

type Members = ReadonlyMap<string, OrgMember>

// `useCommentAuthor()`'s function: a comment's author as the document shows them (a member, a guest on a share link, or
// the agent), over the `membersMap` of `orgMembersStream()`.
export const commentAuthorOf =
	(members: Members) =>
	(comment: ArtifactComment): string => {
		if (comment.created_by_agent) {
			return 'The agent'
		}
		if (comment.anonymous_guest_name) {
			return `${comment.anonymous_guest_name} (guest)`
		}
		return memberName(comment.created_by_user_id ? members.get(comment.created_by_user_id) : undefined)
	}

// `useCommentPerson()`'s function: a comment's author with their picture, for its byline. Guests on a share link have no picture.
export const commentPersonOf =
	(members: Members) =>
	(comment: ArtifactComment): CommentPerson => {
		if (comment.anonymous_guest_name && !comment.created_by_agent) {
			return { name: `${comment.anonymous_guest_name} (guest)`, agent: false }
		}
		const member = comment.created_by_user_id ? members.get(comment.created_by_user_id) : undefined
		return { name: memberName(member), src: member?.profilePictureUrl, agent: comment.created_by_agent }
	}
