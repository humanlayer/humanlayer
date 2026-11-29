import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

/** How close to the bottom still counts as reading the latest. */
const NEAR = 80

/** How long after a click or key press growth counts as the reader's doing. */
const SETTLE_MS = 500

// `useStickToBottom(contentKey)` as a mount on the scroll container: keeps it pinned to the bottom as content arrives,
// unless the reader has scrolled up. It reports `away` (true while they are scrolled up) each time it changes.
// `contentKey` is a primitive that changes when content arrives; `jumps` is a counter the Model bumps to send the
// reader back down (the value at mount is the baseline, so a remount does not jump). On a jump the Model also sets
// `away` to false, as `jump()` did.
//   h.div.onMount(StickToBottom({ contentKey: model.messages.length, jumps: model.jumps }).pipe(Mount.map(ChangedAway)))
export const StickToBottom = Mount.makeStream(
	'StickToBottom',
	{ args: { contentKey: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]), jumps: Schema.Number } },
	(element: HTMLElement, _args, changes) =>
		Stream.callback<boolean>(
			Effect.fnUntraced(function* (queue) {
				let pinned = true
				let lastTop = element.scrollTop
				const onScroll = () => {
					const near = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR
					if (near) {
						pinned = true
					} else if (element.scrollTop < lastTop) {
						pinned = false
					}
					lastTop = element.scrollTop
					Queue.offerUnsafe(queue, !pinned)
				}
				// Growth right after a click or key press is the reader opening something; follow
				// it and the thing they opened scrolls away from under them.
				let touched = 0
				const onTouch = () => {
					touched = performance.now()
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						element.addEventListener('scroll', onScroll, { passive: true })
						element.addEventListener('pointerdown', onTouch, { passive: true })
						element.addEventListener('keydown', onTouch)
						// A narrower view, or content that fills in late, pushes the bottom out of sight without a new message.
						const resized = new ResizeObserver(() => {
							if (pinned && performance.now() - touched > SETTLE_MS) {
								element.scrollTop = element.scrollHeight
							}
						})
						resized.observe(element)
						for (const child of element.children) {
							resized.observe(child)
						}
						return resized
					}),
					(resized) =>
						Effect.sync(() => {
							element.removeEventListener('scroll', onScroll)
							element.removeEventListener('pointerdown', onTouch)
							element.removeEventListener('keydown', onTouch)
							resized.disconnect()
						}),
				)
				let seenKey: string | number | boolean | undefined
				let seenJumps: number | undefined
				yield* Stream.runForEach(changes, ({ contentKey, jumps }) =>
					Effect.sync(() => {
						if (seenJumps !== undefined && jumps !== seenJumps) {
							pinned = true
							Queue.offerUnsafe(queue, false)
							const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
							element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
						} else if (pinned && (seenJumps === undefined || contentKey !== seenKey)) {
							element.scrollTop = element.scrollHeight
						}
						seenKey = contentKey
						seenJumps = jumps
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)
