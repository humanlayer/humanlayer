import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

// `useIsNarrow(ref, thresholdPx)` as a Stream of whether `el`'s content-box width is below `thresholdPx`: the width now,
// then after each resize, batched on `requestAnimationFrame` as the hook did. The Model field starts at `false`.
export const isNarrowStream = (el: HTMLElement, thresholdPx: number): Stream.Stream<boolean> =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let rafId: number | null = null
				let lastWidth = el.getBoundingClientRect().width
				Queue.offerUnsafe(queue, lastWidth < thresholdPx)

				const observer = new ResizeObserver((entries) => {
					if (rafId !== null) {
						return
					}
					rafId = requestAnimationFrame(() => {
						rafId = null
						const entry = entries[entries.length - 1]
						if (!entry) {
							return
						}
						const width = entry.contentRect.width
						if (width === lastWidth) {
							return
						}
						lastWidth = width
						Queue.offerUnsafe(queue, width < thresholdPx)
					})
				})

				observer.observe(el)

				return () => {
					if (rafId !== null) {
						cancelAnimationFrame(rafId)
					}
					observer.disconnect()
				}
			}),
			(stop) => Effect.sync(stop),
		),
	)

// The same on the observed element itself, as the hook was mounted on it. The threshold is read when the mount starts.
//   h.div.onMount(TrackIsNarrow({ thresholdPx: 480 }).pipe(Mount.map((isNarrow) => Message.ChangedNarrow({ isNarrow }))))
export const TrackIsNarrow = Mount.makeStream(
	'app/TrackIsNarrow',
	{ args: { thresholdPx: Schema.Number } },
	(el: HTMLElement, { thresholdPx }) => isNarrowStream(el, thresholdPx),
)
