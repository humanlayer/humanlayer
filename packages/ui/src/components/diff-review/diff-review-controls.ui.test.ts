import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect } from 'effect'
import { it } from 'vitest'

import { DiffReviewControlsDemo } from '../__ports__/diff-review-controls.pair.ui'

const scene = (section: Parameters<typeof HtmlScene.make<typeof DiffReviewControlsDemo>>[1]['section']) =>
  HtmlScene.make(DiffReviewControlsDemo, { section })

it('names the file and its state on each header', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* scene('header')
      s.expect(Locator.attr('aria-label', 'Collapse README.md')).toExist()
      s.expect(Locator.attr('aria-label', 'Expand apps/riptide-ui/src/generated/schema.ts')).toExist()
      s.expect(Locator.attr('aria-label', '2 open comments')).toExist()
      s.expect(Locator.attr('aria-label', '1 open comment')).toExist()
      s.expect(Locator.attr('data-keyboard-focused', 'true')).toHaveCount(1)
      s.expect(Locator.attr('aria-pressed', 'true')).toHaveCount(1)
    }).pipe(Effect.scoped),
  ))

it('shows the order in use on the sort toggle', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* scene('sort')
      s.expect(Locator.attr('title', 'Ordered by path')).toHaveText('Path')
      s.expect(Locator.attr('title', 'Ordered by latest change')).toHaveText('Recent')
    }).pipe(Effect.scoped),
  ))

it('counts both scopes and marks the active one', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* scene('scope')
      s.expect(HtmlLocator.role('tab', { name: 'All (12)' })).toExist()
      s.expect(HtmlLocator.role('tab', { name: 'To review (5)' })).toExist()
      s.expect(Locator.attr('aria-label', 'Review scope')).toHaveCount(2)
    }).pipe(Effect.scoped),
  ))

it('replaces the thread cards with an empty state', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const empty = yield* scene('panel-empty')
      empty.expect(Locator.text('No comments yet. Select lines in the diff to leave one.')).toExist()
      const resolved = yield* scene('panel-resolved')
      resolved.expect(Locator.text('No unresolved comments.')).toExist()
      resolved.expect(Locator.text('Show all (3)')).toExist()
      const live = yield* scene('panel')
      live.expect(Locator.text('First thread')).toExist()
      live.expect(Locator.attr('aria-label', 'Hide comments panel')).toExist()
    }).pipe(Effect.scoped),
  ))

it('draws each pull request bar variant', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* scene('pull-request-bar')
      s.expect(Locator.testId('open-pull-request-bar')).toHaveCount(7)
      s.expect(Locator.testId('open-pull-request-bar-sent')).toExist()
      s.expect(Locator.testId('open-pull-request-bar-connect')).toHaveCount(2)
      s.expect(Locator.text('Asking the agent…')).toExist()
      s.expect(Locator.text('The agent is offline.')).toExist()
    }).pipe(Effect.scoped),
  ))
