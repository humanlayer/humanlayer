import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { draftSessionStorageKeys } from '../lib/draft-session-storage-keys'
import { createMockComment } from './__stories__/comment-fixtures'
import {
  ClearCommentEditDraft,
  CommentCard,
  CommentCardEvents,
  CommentEditForm,
  CommentEditFormEvents,
  WriteCommentEditDraft,
} from './comment-card.ui'

const comment = createMockComment({ id: 'c1', created_by_user_id: 'me', content_text: 'Original' })
const props = { comment, currentUserId: 'me', canEdit: true, canResolve: true, canAppendToAgentInput: true }

describe('CommentCard', () => {
  beforeEach(() => window.sessionStorage.clear())
  afterEach(() => window.sessionStorage.clear())

  test('shows only the controls its callbacks asked for', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const full = yield* HtmlServer.renderToHtml(CommentCard, { ...props, canCollapse: true })
        expect(full.html).toContain('aria-label="Collapse comment"')
        const bare = yield* HtmlServer.renderToHtml(CommentCard, { comment, currentUserId: 'someone-else' })
        expect(bare.html).not.toContain('Collapse comment')
        expect(bare.html).not.toContain('lucide-pencil')
        expect(bare.html).not.toContain('lucide-check')
      }),
    ))

  test('a saved edit draft shows the hint, which opens the editor', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        window.sessionStorage.setItem(draftSessionStorageKeys.edit('c1'), JSON.stringify('half'))
        const s = yield* Story.make(CommentCard, props)
        expect(s.model.editDraft).toBe('half')
        const edited = s.send({ _tag: 'ClickedEditInProgress' })
        expect(edited.model.isEditing).toBe(true)
      }).pipe(Effect.scoped),
    ))

  test('a submitted edit asks the parent only when the text changed', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const same = (yield* Story.make(CommentCard, props)).send({ _tag: 'ClickedEdit' })
        same.send({ _tag: 'SubmittedEditForm', trimmed: 'Original' })
        expect(same.model.isEditing).toBe(false)
        const changed = (yield* Story.make(CommentCard, props)).send({ _tag: 'ClickedEdit' })
        changed
          .send({ _tag: 'SubmittedEditForm', trimmed: 'New' })
          .emitted(
            CommentCardEvents.Edited({
              commentId: 'c1',
              contentText: 'New',
              contentJson: JSON.stringify({
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'New' }] }],
              }),
            }),
          )
      }).pipe(Effect.scoped),
    ))

  test('send comment to agent and resolve appends, then resolves', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const s = yield* Story.make(CommentCard, props)
        const picked = s.send({ _tag: 'PickedMenuItem', value: 'send-comment-and-resolve' })
        expect(picked.model.isEditing).toBe(false)
        picked.emitted(
          CommentCardEvents.RequestedAppendToAgentInput({ text: '<comment id="c1">\nme: Original\n</comment>' }),
          CommentCardEvents.Resolved({ commentId: 'c1' }),
        )
      }).pipe(Effect.scoped),
    ))
})

describe('CommentEditForm', () => {
  beforeEach(() => window.sessionStorage.clear())
  afterEach(() => window.sessionStorage.clear())
  const formProps = { commentId: 'c1', initialText: 'Original', isReply: false }

  test('starts from the saved draft, else the comment text', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        expect((yield* Story.make(CommentEditForm, formProps)).model.value).toBe('Original')
        window.sessionStorage.setItem(draftSessionStorageKeys.edit('c1'), JSON.stringify('draft'))
        expect((yield* Story.make(CommentEditForm, formProps)).model.value).toBe('draft')
      }).pipe(Effect.scoped),
    ))

  test('submitting an empty field cancels, otherwise it submits the trimmed text', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const empty = (yield* Story.make(CommentEditForm, formProps)).send({ _tag: 'UpdatedValue', value: '   ' })
        empty.resolve(WriteCommentEditDraft, Component.noop)
        empty
          .send({ _tag: 'ClickedSave' })
          .emitted(CommentEditFormEvents.Cancelled())
          .resolve(ClearCommentEditDraft, Component.noop)
        const filled = (yield* Story.make(CommentEditForm, formProps)).send({ _tag: 'UpdatedValue', value: ' hi ' })
        filled.resolve(WriteCommentEditDraft, Component.noop)
        filled
          .send({ _tag: 'PressedSubmitShortcut' })
          .emitted(CommentEditFormEvents.Submitted({ trimmed: 'hi' }))
          .resolve(ClearCommentEditDraft, Component.noop)
      }).pipe(Effect.scoped),
    ))
})
