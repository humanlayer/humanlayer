import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { CopyCommentText } from '@humanlayer/ui/components/comment-card.ui'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	CommentsBulkActionsDropdown,
	CommentsBulkActionsMessage as Message,
	commentsBulkActionsStateOf,
	unresolvedThreadsOf,
} from './CommentsBulkActionsDropdown.ui'

// SAFETY: a test row: the port reads only these fields.
const comment = (fields: Record<string, unknown>) =>
	({ is_deleted: false, is_resolved: false, ...fields }) as ArtifactComment

const rows = [
	comment({ id: 'c1', content_text: 'root', created_by_user_id: 'u1', reply_to_comment_id: null }),
	comment({ id: 'c2', content_text: 'reply', created_by_user_id: 'u2', reply_to_comment_id: 'c1' }),
	comment({ id: 'c3', content_text: 'done', created_by_user_id: 'u1', reply_to_comment_id: null, is_resolved: true }),
	comment({ id: 'c4', content_text: 'gone', created_by_user_id: 'u1', reply_to_comment_id: null, is_deleted: true }),
]

it('groups the unresolved root comments with their live replies', () => {
	const threads = unresolvedThreadsOf(rows)
	expect(threads.map((thread) => thread.rootComment.id)).toEqual(['c1'])
	expect(threads[0]?.replies.map((reply) => reply.id)).toEqual(['c2'])
	expect(threads[0]?.markdownContext).toBeNull()
})

it('offers the send actions only while the session input editor can append', () => {
	const threads = unresolvedThreadsOf(rows)
	expect(commentsBulkActionsStateOf(threads, false)).toEqual({
		threadCount: 1,
		canSendToAgent: false,
		canResolveAll: true,
	})
	expect(commentsBulkActionsStateOf(threads, true).canSendToAgent).toBe(true)
})

it('copies the formatted comments when the copy action is picked', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(CommentsBulkActionsDropdown, {
				artifactId: 'art1',
				artifactFilename: 'plan.md',
			})
			s.send(Message.ChangedComments({ comments: rows }))
				.send(Message.PickedAction({ action: 'copy' }))
				.expectExact(CopyCommentText)
				.resolve(CopyCommentText, Component.noop)
		}).pipe(Effect.scoped),
	))
