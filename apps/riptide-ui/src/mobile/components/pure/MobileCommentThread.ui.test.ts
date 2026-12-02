import { Component } from '@effect/ui'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect } from 'effect'
import { it } from 'vitest'

import { MobileCommentComposer, MobileCommentComposerEvents } from './MobileCommentComposer.ui'
import type { MobileCommentUserInfo } from './MobileCommentThread.ui'
import {
	ClearReplyDraft,
	FocusEditTextareaAtEnd,
	MobileCommentRow,
	MobileCommentRowEvents,
	MobileCommentThread,
	MobileCommentThreadEvents,
} from './MobileCommentThread.ui'

// Days ago, so the relative label stays "3d ago" for the length of a run.
const DAYS_AGO = (days: number) => BigInt(Date.now() - days * 86_400_000)

const USER_LOOKUP = new Map<string, MobileCommentUserInfo>([
	['user_anna', { displayName: 'Anna Chen' }],
	['user_bob', { displayName: 'Bob Park' }],
])

const makeComment = (overrides: Partial<ArtifactComment>): ArtifactComment => ({
	id: 'comment-root',
	organization_id: 'org_mock',
	resource_owner_user_id: 'user_anna',
	task_id: 'task_mock',
	created_by_user_id: 'user_anna',
	reply_to_comment_id: null,
	created_at: DAYS_AGO(3),
	updated_at: DAYS_AGO(3),
	content_text: 'This should probably handle the empty-list case.',
	content_json: null,
	anchor_json: null,
	artifact_id: 'artifact_mock',
	created_at_artifact_version_id: null,
	commented_upon_block_text: null,
	previous_block_text: null,
	next_block_text: null,
	kind: 'comment',
	is_resolved: false,
	resolved_by_user_id: null,
	is_deleted: false,
	created_by_agent: false,
	anonymous_author_id: null,
	anonymous_guest_name: null,
	created_via_public_share: false,
	...overrides,
})

const ROOT_COMMENT = makeComment({ content_text: 'Should we wrap this in a try/catch? fetchData can reject.' })

const REPLIES = [
	makeComment({
		id: 'comment-reply-1',
		reply_to_comment_id: 'comment-root',
		created_by_user_id: 'user_bob',
		created_at: DAYS_AGO(2),
		content_text: 'Good call, adding it now.',
	}),
	makeComment({
		id: 'comment-reply-2',
		reply_to_comment_id: 'comment-root',
		created_by_user_id: 'user_bob',
		created_by_agent: true,
		created_at: DAYS_AGO(1),
		content_text: 'Done in the latest revision.',
	}),
]

const makeRow = (currentUserId: string) =>
	HtmlScene.make(MobileCommentRow, { comment: ROOT_COMMENT, currentUserId, userLookup: USER_LOOKUP })

const editButton = HtmlLocator.role('button', { name: 'Edit comment' })

it('mobile comment row: shows edit and delete on the current user own comment only', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const own = yield* makeRow('user_anna')
			own.expect(editButton).toExist()
			const other = yield* makeRow('user_carol')
			other.expect(editButton).toBeAbsent()
		}).pipe(Effect.scoped),
	))

it('mobile comment row: asks twice before it reports a delete', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const confirm = HtmlLocator.role('button', { name: 'Tap again to confirm delete' })
			const s = yield* makeRow('user_anna')
			s.click(HtmlLocator.role('button', { name: 'Delete comment' }))
				.expect(confirm)
				.toExist()
				.click(confirm)
				.emitted(MobileCommentRowEvents.Deleted({ commentId: ROOT_COMMENT.id }))
		}).pipe(Effect.scoped),
	))

it('mobile comment row: reports an edit with the trimmed text, and nothing for an unchanged text', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const field = HtmlLocator.role('textbox', { name: 'Edit comment' })
			const save = HtmlLocator.role('button', { name: 'Save' })
			const s = yield* makeRow('user_anna')
			s.click(editButton)
				.expect(field)
				.toHaveValue(ROOT_COMMENT.content_text)
				.expectMount(FocusEditTextareaAtEnd())
				.type(field, '  Reworded.  ')
				.click(save)
				.emitted(MobileCommentRowEvents.Edited({ commentId: ROOT_COMMENT.id, contentText: 'Reworded.' }))
				.expect(field)
				.toBeAbsent()
				.click(editButton)
				.expectMount(FocusEditTextareaAtEnd())
				.click(save)
				.expect(field)
				.toBeAbsent()
		}).pipe(Effect.scoped),
	))

it('mobile comment thread: passes its rows and composer events to its parent', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(MobileCommentThread, {
				rootComment: ROOT_COMMENT,
				replies: REPLIES,
				currentUserId: 'user_anna',
				userLookup: USER_LOOKUP,
			})
			s.childEmit(
				MobileCommentRow,
				ROOT_COMMENT.id,
				MobileCommentRowEvents.Deleted({ commentId: ROOT_COMMENT.id }),
			)
				.emitted(MobileCommentThreadEvents.Deleted({ commentId: ROOT_COMMENT.id }))
				.childEmit(
					MobileCommentComposer,
					MobileCommentComposerEvents.Submitted({ contentText: 'Thanks', contentJson: '{}' }),
				)
				.expectExact(ClearReplyDraft)
				.emitted(MobileCommentThreadEvents.Replied({ parentCommentId: ROOT_COMMENT.id, contentText: 'Thanks' }))
				.resolve(ClearReplyDraft, Component.noop)
		}).pipe(Effect.scoped),
	))
