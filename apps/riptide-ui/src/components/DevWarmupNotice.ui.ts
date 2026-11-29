import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'

export type WarmupHotContext = {
	on: (event: 'vite:afterUpdate', callback: () => void) => void
	off: (event: 'vite:afterUpdate', callback: () => void) => void
	dispose: (callback: () => void) => void
}

export const DevWarmupNoticeProps = Schema.Struct({ hot: Schema.optional(opaque<WarmupHotContext | null>()) })

const DevWarmupNoticeMessage = UiSchema.TaggedEnum({
	ShowedAfterUpdate: {},
	ClickedDismiss: {},
})

// Every Vite update shows the notice again; the listener goes with the component or with the module.
const afterUpdateStream = (hot: WarmupHotContext): Stream.Stream<void> =>
	Stream.callback<void>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const show = () => {
					Queue.offerUnsafe(queue, undefined)
				}
				hot.on('vite:afterUpdate', show)
				let disposed = false
				const cleanup = () => {
					if (disposed) {
						return
					}
					disposed = true
					hot.off('vite:afterUpdate', show)
				}
				hot.dispose(cleanup)
				return cleanup
			}),
			(cleanup) => Effect.sync(cleanup),
		),
	)

// DEV is Vite's serving mode, not the release channel (packaged dev builds are production).
// `hot` is `import.meta.hot`: the notice draws nothing without it or outside Vite's dev server.
export const DevWarmupNotice = Html.component({
	name: 'DevWarmupNotice',
	props: DevWarmupNoticeProps,
	model: Schema.Struct({ visible: Schema.Boolean }),
	message: DevWarmupNoticeMessage,
}).make({
	init: () => ({ visible: true }),
	update: {
		ShowedAfterUpdate: ($) => $.evolve({ visible: true }),
		ClickedDismiss: ($) => $.evolve({ visible: false }),
	},
	subscriptions: ({ props }) => {
		const { hot } = props
		return [
			import.meta.env.DEV &&
				hot !== undefined &&
				hot !== null &&
				Subscription.make(
					'after-update',
					afterUpdateStream(hot).pipe(Stream.map(() => DevWarmupNoticeMessage.ShowedAfterUpdate())),
				),
		]
	},
	view: (h, model) => {
		const { hot } = h.props
		if (!import.meta.env.DEV || hot === undefined || hot === null || !model.visible) {
			return h.text('')
		}
		// No timer: elapsed time or completed HMR does not mean lazy routes are warmed up.
		return h.aside
			.attr('aria-label', 'Development performance notice')
			.class(
				'fixed bottom-10 left-3 z-40 flex max-w-sm items-start gap-3 rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground shadow-sm',
			)
			.children(
				h.p
					.attr('role', 'status')
					.children(
						h.span.class('font-medium text-foreground').children('Development · Vite HMR'),
						h.br,
						'First renders after startup or code changes may be slower while Vite rebuilds modules. Allow warm-up before profiling.',
					),
				h.button
					.attrs({ type: 'button', 'aria-label': 'Dismiss development performance notice' })
					.class(
						'shrink-0 rounded px-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
					)
					.on('click', DevWarmupNoticeMessage.ClickedDismiss())
					.children('×'),
			)
	},
})
