import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { ScrollArea as KitScrollArea, type ScrollAreaOrientation } from '@effect/ui-kit/ScrollArea'

import { cn } from '../lib/utils'

const SCROLL_HIDE_DELAY_MILLISECONDS = 600

// The kit's parts, as the closure of its `ScrollArea` receives them.
interface ScrollAreaParts {
  readonly hovering: boolean
  readonly root: View.Part<'div', []>
  readonly viewport: View.Part<'div', []>
  readonly content: View.Part<'div', []>
  readonly scrollbar: <B extends View.PartTarget<'div'>, T extends View.PartTarget<'div'>>(input: {
    readonly element: B
    readonly thumb: T
    readonly orientation?: ScrollAreaOrientation | undefined
    readonly keepMounted?: boolean | undefined
  }) => View.WithRequirements<B, View.Requirements<T>> | undefined
}

// Radix's `type="hover"` scrollbar exists only while the pointer is over the root, and only on an axis that overflows (the kit hides an axis that does not).
// Here it stays in the DOM, `visibility: hidden` while the pointer is away: the kit's mount sizes the thumb only while the track exists, so a track added on hover would show a full-height thumb until the next scroll.
// `ScrollBar(h, scrollArea, { orientation: 'vertical' })` is shadcn's `<ScrollBar />`.
export const ScrollBar = <Msg>(
  h: Html.H<Msg>,
  scrollArea: ScrollAreaParts,
  input?: {
    readonly class?: string | undefined
    readonly orientation?: ScrollAreaOrientation | undefined
  },
) => {
  const orientation = input?.orientation ?? 'vertical'
  const state = scrollArea.hovering ? 'visible' : 'hidden'
  return scrollArea.scrollbar({
    orientation,
    element: h.div
      .attrs({ 'data-slot': 'scroll-area-scrollbar', 'data-state': state })
      // Radix hides a hover scrollbar `scrollHideDelay` (600 ms) after the pointer leaves and shows it at once on enter:
      // `visibility` switches discretely, so a delayed transition holds it visible that long without a timer.
      .style(
        scrollArea.hovering
          ? { transition: 'visibility 0s' }
          : { visibility: 'hidden', transition: `visibility 0s linear ${SCROLL_HIDE_DELAY_MILLISECONDS}ms` },
      )
      .class(
        cn(
          'flex touch-none p-px transition-colors select-none',
          orientation === 'vertical' && 'h-full w-2.5 border-l border-l-transparent',
          orientation === 'horizontal' && 'h-2.5 flex-col border-t border-t-transparent',
          input?.class,
        ),
      ),
    thumb: h.div
      .attrs({ 'data-slot': 'scroll-area-thumb', 'data-state': state })
      .class('bg-border relative flex-1 rounded-full'),
  })
}

// shadcn's `<ScrollArea className>{children}</ScrollArea>`. Radix's wrapper `<div style="min-width:100%;display:table">` is the kit's content part with `width:100%` (the kit appends `min-width:fit-content`).
// The kit's component owns hover and overflow state, so give each ScrollArea one view a `key` when it draws two.
export const ScrollArea = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  KitScrollArea(h, {
    key: input.key,
    view: (scrollArea) =>
      scrollArea
        .root(h.div.attrs({ 'data-slot': 'scroll-area', dir: 'ltr' }).class(cn('relative', input.class)))
        .children(
          scrollArea
            .viewport(
              h.div
                .attrs({ 'data-radix-scroll-area-viewport': '', 'data-slot': 'scroll-area-viewport' })
                .class(
                  'focus-visible:ring-ring/50 size-full rounded-[inherit] transition-[color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:outline-1',
                ),
            )
            .children(scrollArea.content(h.div.style({ display: 'table', width: '100%' })).children(input.children)),
          ScrollBar(h, scrollArea),
        ),
  })
