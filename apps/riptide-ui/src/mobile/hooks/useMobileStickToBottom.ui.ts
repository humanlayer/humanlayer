import { Mount } from '@effect/ui'
import { Effect, Stream } from 'effect'

import { AT_BOTTOM_THRESHOLD_PX } from './useMobileStickToBottom'

// `useMobileStickToBottom()` as one mount on the scroll container: `scrollRef` and `contentRef` were two refs, and an
// element takes one mount, so this observes the container's children instead (the content element is one of them, and
// one that arrives later is picked up). It pins to the bottom when content first measures, then follows growth while
// the reader is within the threshold of the bottom.
//   h.div.class('overflow-y-auto').onMount(MobileStickToBottom()).children(h.div.children(rows))
export const MobileStickToBottom = Mount.makeStream('MobileStickToBottom', {}, (element: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let isAtBottom = true
				let frame: number | null = null

				const onScroll = () => {
					isAtBottom =
						element.scrollHeight - element.scrollTop - element.clientHeight < AT_BOTTOM_THRESHOLD_PX
				}
				element.addEventListener('scroll', onScroll, { passive: true })

				if (typeof ResizeObserver === 'undefined') {
					return () => {
						element.removeEventListener('scroll', onScroll)
					}
				}

				// The observer fires once on `observe()`, which pins to the bottom on first layout, then on every
				// content-size change (new rows, streaming text growing the list).
				const resized = new ResizeObserver(() => {
					if (!isAtBottom || frame !== null) {
						return
					}
					frame = requestAnimationFrame(() => {
						frame = null
						element.scrollTop = element.scrollHeight
						isAtBottom = true
					})
				})
				const observed = new Set<Element>()
				const observeChildren = () => {
					for (const child of observed) {
						if (child.parentElement !== element) {
							observed.delete(child)
							resized.unobserve(child)
						}
					}
					for (const child of element.children) {
						if (!observed.has(child)) {
							observed.add(child)
							resized.observe(child)
						}
					}
				}
				observeChildren()
				const changed = new MutationObserver(observeChildren)
				changed.observe(element, { childList: true })

				return () => {
					element.removeEventListener('scroll', onScroll)
					changed.disconnect()
					resized.disconnect()
					if (frame !== null) {
						cancelAnimationFrame(frame)
					}
				}
			}),
			(stop) => Effect.sync(stop),
		),
	),
)
