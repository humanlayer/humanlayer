import { Component } from '@effect/ui'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Effect } from 'effect'
import { it } from 'vitest'

import { REPLIES, ROOT_COMMENT, USER_LOOKUP } from './__ports__/mobile-thread.pair.config'
import { MobileCommentComposer, MobileCommentComposerEvents } from './MobileCommentComposer.ui'
import {
	ClearReplyDraft,
	FocusEditTextareaAtEnd,
	MobileCommentRow,
	MobileCommentRowEvents,
	MobileCommentThread,
	MobileCommentThreadEvents,
} from './MobileCommentThread.ui'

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
