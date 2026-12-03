import { Mount } from '@effect/ui'
import type { DiffStyle } from '@humanlayer/ui/components/diff-style-provider.ui'
import { fitDiffStyle, fitsSplitDiff } from '@humanlayer/ui/lib/diff-review/fit-diff-style'
import { Effect, Queue, Stream } from 'effect'

// `useFittedDiffStyle(preferred)` as a Mount plus a pure function. The Model holds `splitFits`, initially `true`,
// as the hook's state did.
//   view:   pane.onMount(MeasureDiffPane().pipe(Mount.map((splitFits) => Message.MeasuredPane({ splitFits }))))
//   update: MeasuredPane sets `splitFits`; the style to render is `fittedDiffStyle(preferred, model.splitFits)`.
// The mount measures on attach, then on every resize of the pane.
export const MeasureDiffPane = Mount.makeStream('MeasureDiffPane', {}, (node: HTMLElement) =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				Queue.offerUnsafe(queue, fitsSplitDiff(node.getBoundingClientRect().width))
				if (typeof ResizeObserver === 'undefined') {
					return () => {}
				}
				const observer = new ResizeObserver((entries) => {
					const entry = entries.at(-1)
					if (entry) {
						Queue.offerUnsafe(queue, fitsSplitDiff(entry.contentRect.width))
					}
				})
				observer.observe(node)
				return () => observer.disconnect()
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

export const fittedDiffStyle = (preferred: DiffStyle, splitFits: boolean): DiffStyle =>
	fitDiffStyle(preferred, splitFits)
