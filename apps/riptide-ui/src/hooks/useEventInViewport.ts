import type { Virtualizer } from '@tanstack/react-virtual'
import { Effect, Queue, Stream } from 'effect'

// `useEventInViewport(virtualizerRef, parentRef, eventId)` as a Stream of whether the row keyed by `eventId` is within
// the scroll container's viewport. The Model field starts at `false`, as the hook's state did.
//   Subscription.make('event-in-viewport', [eventId], ([eventId]) =>
//     eventInViewportStream(virtualizerRef, parentRef, eventId).pipe(Stream.map(ChangedInViewport)))
// Declared with a null `eventId` it emits `false` and stops. The refs are read when the stream starts, so key the
// Subscription on whatever replaces them.
interface Ref<T> {
	readonly current: T
}

export const eventInViewportStream = (
	virtualizerRef: Ref<Virtualizer<HTMLDivElement, Element> | null>,
	parentRef: Ref<HTMLDivElement | null>,
	eventId: string | null,
): Stream.Stream<boolean> => {
	if (!eventId) {
		return Stream.make(false)
	}
	return Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let raf = 0
				let attached: HTMLDivElement | null = null
				let ro: ResizeObserver | null = null
				let run: (() => void) | null = null

				const compute = (el: HTMLDivElement): boolean => {
					const v = virtualizerRef.current
					if (!v) {
						return false
					}
					const target = v.getVirtualItems().find((it) => it.key === eventId)
					if (!target) {
						return false
					}
					const top = el.scrollTop
					const bottom = top + el.clientHeight
					return target.start < bottom && target.end > top
				}

				const setup = () => {
					const el = parentRef.current
					if (!el) {
						// The parent ref is not populated on the first frame; retry on the next.
						raf = requestAnimationFrame(setup)
						return
					}
					attached = el
					run = () => {
						cancelAnimationFrame(raf)
						raf = requestAnimationFrame(() => {
							Queue.offerUnsafe(queue, compute(el))
						})
					}
					run()
					el.addEventListener('scroll', run, { passive: true })
					ro = new ResizeObserver(run)
					ro.observe(el)
				}

				setup()

				return () => {
					cancelAnimationFrame(raf)
					if (attached && run) {
						attached.removeEventListener('scroll', run)
					}
					ro?.disconnect()
				}
			}),
			(stop) => Effect.sync(stop),
		),
	).pipe(Stream.changes)
}
