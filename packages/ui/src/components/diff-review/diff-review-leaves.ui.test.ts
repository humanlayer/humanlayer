import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect } from 'effect'
import { it } from 'vitest'

import {
  DiffHotkeyFooterDemo,
  DiffLoadingSkeletonDemo,
  ReviewProgressDemo,
} from '../__ports__/diff-review-leaves.pair.ui'
import { EventIconDemo, FileMentionDemo } from '../__ports__/event-icon.pair.ui'

it('labels each progress bar and clamps its fill', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ReviewProgressDemo, {})
      s.expect(Locator.attr('aria-label', '5 of 12 changed lines reviewed')).toHaveAttribute('class', 'opacity-80')
      s.expect(Locator.attr('aria-label')).toHaveCount(5)
    }).pipe(Effect.scoped),
  ))

it('draws a status skeleton for each diff style', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(DiffLoadingSkeletonDemo, {})
      s.expect(HtmlLocator.role('status')).toHaveCount(2)
      s.expect(Locator.testId('diff-loading-skeleton')).toHaveCount(2)
    }).pipe(Effect.scoped),
  ))

it('shows the shift hint only while the range can extend', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(DiffHotkeyFooterDemo, {})
      s.expect(Locator.attr('title', 'Shift-click or Shift-J/K extends the selected line range')).toHaveCount(2)
      s.expect(Locator.attr('data-diff-hotkey-footer')).toHaveCount(4)
    }).pipe(Effect.scoped),
  ))

it('draws one svg per event icon', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(EventIconDemo, {})
      s.expect(Locator.tag('svg')).toHaveCount(21)
    }).pipe(Effect.scoped),
  ))

it('marks each mention with its kind', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(FileMentionDemo, {})
      s.expect(Locator.attr('data-is-artifact', 'true')).toHaveText('@artifact:research.md')
      s.expect(Locator.attr('data-is-directory', 'true')).toHaveText('@file:src/components/')
      s.expect(Locator.attr('data-mention', 'only/id.ts')).toHaveText('@file:only/id.ts')
    }).pipe(Effect.scoped),
  ))
