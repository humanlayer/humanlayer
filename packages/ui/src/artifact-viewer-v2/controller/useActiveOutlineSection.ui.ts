import { Component, Mount } from '@effect/ui'
import type { Editor } from '@tiptap/react'
import { Effect, Schema, Stream } from 'effect'
import { create } from 'zustand'

import { opaque } from '../../effect-ui/opaque'
import { selectActiveOutlineSection, type ObservedHeadingPosition } from '../toc/active-outline-section'
import { flattenOutline, type OutlineItem } from '../toc/build-outline'

export const ACTIVATION_LINE_PX = 80

export const BOTTOM_EPSILON_PX = 2
export const SCROLL_SETTLE_MS = 200

export function bindOutlineScroll(
  element: HTMLElement,
  handleScroll: () => void,
  scheduleMeasure: () => void,
): () => void {
  let observer: ResizeObserver | null = null
  element.addEventListener('scroll', handleScroll, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(scheduleMeasure)
    observer.observe(element)
  }
  return () => {
    element.removeEventListener('scroll', handleScroll)
    observer?.disconnect()
  }
}

export interface ActiveOutlineState {
  activeHeadingId: string | null
}

/** Module-level active-heading state; outline rows subscribe to it directly. */
export const useActiveOutlineStore = create<ActiveOutlineState>(() => ({ activeHeadingId: null }))

export interface TrackerArgs {
  readonly editor: Editor | null
  readonly outlineItems: OutlineItem[]
  readonly suppressions: number
}

export interface OutlineTracker {
  readonly update: (args: TrackerArgs) => void
  readonly dispose: () => void
}

// The hook's measuring, rAF batching and scroll-settle suppression for one scroll element, as plain code the mount holds.
export function trackOutlineScroll(el: HTMLElement, first: TrackerArgs): OutlineTracker {
  let latest = first
  let raf: number | null = null
  let suppressed = false
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  const armSettleTimer = () => {
    if (settleTimer) {
      clearTimeout(settleTimer)
    }
    settleTimer = setTimeout(() => {
      settleTimer = null
      suppressed = false
    }, SCROLL_SETTLE_MS)
  }

  const measure = () => {
    const view = latest.editor?.view
    if (!view) {
      return
    }
    const orderedItems = flattenOutline(latest.outlineItems)
    if (orderedItems.length === 0) {
      return
    }

    const containerTop = el.getBoundingClientRect().top
    const headings: ObservedHeadingPosition[] = []
    for (const item of orderedItems) {
      const dom = view.nodeDOM(item.pos)
      if (dom instanceof HTMLElement) {
        headings.push({ id: item.id, top: dom.getBoundingClientRect().top - containerTop })
      }
    }

    const atBottom =
      el.scrollHeight > el.clientHeight && el.scrollTop + el.clientHeight >= el.scrollHeight - BOTTOM_EPSILON_PX
    const next = selectActiveOutlineSection({ headings, activationLine: ACTIVATION_LINE_PX, atBottom })
    if (useActiveOutlineStore.getState().activeHeadingId !== next) {
      useActiveOutlineStore.setState({ activeHeadingId: next })
    }
  }

  const scheduleMeasure = () => {
    if (raf !== null) {
      return
    }
    raf = requestAnimationFrame(() => {
      raf = null
      measure()
    })
  }

  const handleScroll = () => {
    if (suppressed) {
      armSettleTimer()
      return
    }
    scheduleMeasure()
  }

  const unbindScroll = bindOutlineScroll(el, handleScroll, scheduleMeasure)

  return {
    update: (args) => {
      if (args.suppressions !== latest.suppressions) {
        suppressed = true
        armSettleTimer()
      }
      latest = args
    },
    dispose: () => {
      unbindScroll()
      if (raf !== null) {
        cancelAnimationFrame(raf)
        raf = null
      }
      if (settleTimer) {
        clearTimeout(settleTimer)
        settleTimer = null
        suppressed = false
      }
    },
  }
}

// Put on the artifact document's scroll element: keeps `useActiveOutlineStore` in step with its scroll position and resizes. Raising `suppressions` (the port of `suppressScrollTracking()`) mutes scroll tracking until the scroll settles; the value it has when the element mounts is the baseline.
// The port has no `scrollElRef`: keep the element with `Html.ref` and read it from a Command.
export const TrackActiveOutline = Mount.make(
  'TrackActiveOutline',
  { args: { editor: opaque<Editor | null>(), outlineItems: opaque<OutlineItem[]>(), suppressions: Schema.Number } },
  (node: HTMLElement, args, changes) =>
    Effect.gen(function* () {
      const tracker = yield* Effect.acquireRelease(
        Effect.sync(() => trackOutlineScroll(node, args)),
        (held) => Effect.sync(held.dispose),
      )
      yield* Stream.runForEach(changes, (next) => Effect.sync(() => tracker.update(next)))
      return Component.noop
    }),
)

// The port of the hook's `setActiveHeadingId`: call it inside a Command's `Effect.sync`.
export const setActiveHeadingId = (id: string | null) => {
  if (useActiveOutlineStore.getState().activeHeadingId !== id) {
    useActiveOutlineStore.setState({ activeHeadingId: id })
  }
}
