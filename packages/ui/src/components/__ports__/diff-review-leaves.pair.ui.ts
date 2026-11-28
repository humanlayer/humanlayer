import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DiffHotkeyFooter } from '../diff-review/DiffHotkeyFooter.ui'
import { DiffLoadingSkeleton } from '../diff-review/diff-loading-skeleton.ui'
import { ReviewProgress } from '../diff-review/review-progress.ui'

const Demo = <Name extends string>(name: Name) =>
  Html.component({ name, props: Schema.Struct({}), model: Schema.Struct({}), message: Schema.Never })

export const ReviewProgressDemo = Demo('ReviewProgressDemo').make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('flex w-64 flex-col gap-3 p-4')
      .children(
        ReviewProgress(h, { reviewed: 0, total: 0 }),
        ReviewProgress(h, { reviewed: 0, total: 12 }),
        ReviewProgress(h, { reviewed: 5, total: 12, class: 'opacity-80' }),
        ReviewProgress(h, { reviewed: 12, total: 12 }),
        ReviewProgress(h, { reviewed: 20, total: 12 }),
      ),
})

export const DiffLoadingSkeletonDemo = Demo('DiffLoadingSkeletonDemo').make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('flex w-[640px] flex-col gap-4 p-4')
      .children(
        DiffLoadingSkeleton(h, { diffStyle: 'unified' }).key('unified'),
        DiffLoadingSkeleton(h, { diffStyle: 'split' }).key('split'),
      ),
})

export const DiffHotkeyFooterDemo = Demo('DiffHotkeyFooterDemo').make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('flex w-[420px] flex-col gap-3 p-4')
      .children(
        DiffHotkeyFooter(h, { canExtendRange: false, isFullscreen: false }).key('a'),
        DiffHotkeyFooter(h, { canExtendRange: true, isFullscreen: false }).key('b'),
        DiffHotkeyFooter(h, { canExtendRange: false, isFullscreen: true }).key('c'),
        DiffHotkeyFooter(h, { canExtendRange: true, isFullscreen: true }).key('d'),
      ),
})
