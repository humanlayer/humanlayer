import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { draftSessionStorageKeys } from '../lib/draft-session-storage-keys'
import { clearNewCommentDraft, NewCommentForm } from './new-comment-form.ui'

const anchor = { commentedUponBlockText: 'const a = 1', previousBlockText: null, nextBlockText: null }

describe('NewCommentForm', () => {
  beforeEach(() => window.sessionStorage.clear())
  afterEach(() => window.sessionStorage.clear())

  test('starts from the artifact draft and follows the artifact key', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        window.sessionStorage.setItem(draftSessionStorageKeys.newComment('a1'), JSON.stringify('saved text'))
        const s = yield* Story.make(NewCommentForm, { artifactId: 'a1' })
        expect(s.model.draft).toBe('saved text')
        expect(s.subscriptions).toEqual([expect.stringContaining('draft')])
      }).pipe(Effect.scoped),
    ))

  test('an anchored form asks for the comment, an unanchored one leaves a comment', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const anchored = yield* HtmlServer.renderToHtml(NewCommentForm, {
          artifactId: 'a1',
          pendingCommentAnchor: anchor,
        })
        expect(anchored.html).toContain('placeholder="Add comment..."')
        const plain = yield* HtmlServer.renderToHtml(NewCommentForm, { artifactId: 'a1' })
        expect(plain.html).toContain('placeholder="Leave a comment..."')
        expect(plain.html).toContain('rounded-md border overflow-hidden bg-card')
      }),
    ))

  test('the discard button shows only when the parent can cancel the highlight', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const cancellable = yield* HtmlServer.renderToHtml(NewCommentForm, {
          artifactId: 'a1',
          canCancelHighlight: true,
        })
        expect(cancellable.html).toContain('<svg')
        expect(cancellable.html).toContain('lucide-x')
        const plain = yield* HtmlServer.renderToHtml(NewCommentForm, { artifactId: 'a1' })
        expect(plain.html).not.toContain('lucide-x')
      }),
    ))

  test('clearNewCommentDraft removes the artifact draft', () => {
    const key = draftSessionStorageKeys.newComment('a1')
    window.sessionStorage.setItem(key, JSON.stringify('x'))
    clearNewCommentDraft('a1')
    expect(window.sessionStorage.getItem(key)).toBeNull()
  })
})
