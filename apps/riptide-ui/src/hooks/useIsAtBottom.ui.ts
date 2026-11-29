import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

// `useIsAtBottom(parentRef, threshold)` as a Stream of whether `el` is within `threshold` pixels of its bottom, on every
// scroll and resize. The hook's ref started at `true`: start the Model field there. Unlike the ref, a change is a
// message, so a view can read it; it re-renders only when the value flips.
export const isAtBottomStream = (el: HTMLElement, threshold = 60): Stream.Stream<boolean> =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const update = () => {
					Queue.offerUnsafe(queue, el.scrollHeight - el.scrollTop - el.clientHeight < threshold)
				}
				const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
				resizeObserver?.observe(el)
				el.addEventListener('scroll', update, { passive: true })
				return () => {
					resizeObserver?.disconnect()
					el.removeEventListener('scroll', update)
				}
			}),
			(stop) => Effect.sync(stop),
		),
	).pipe(Stream.changes)

// The same on the scroll container itself, as the hook was mounted on it. The threshold is read when the mount starts.
//   h.div.onMount(TrackIsAtBottom({ threshold: 60 }).pipe(Mount.map((isAtBottom) => Message.ChangedAtBottom({ isAtBottom }))))
export const TrackIsAtBottom = Mount.makeStream(
	'app/TrackIsAtBottom',
	{ args: { threshold: Schema.Number } },
	(el: HTMLElement, { threshold }) => isAtBottomStream(el, threshold),
)
