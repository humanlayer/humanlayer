import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { X } from 'lucide'

/** How long a toast stays; one with a button stays longer, so there is time to reach it. */
const SHOW_MS = 5000
const SHOW_WITH_ACTION_MS = 8000

const ToastShown = Schema.Struct({
	id: Schema.Number,
	text: Schema.String,
	action: Schema.optional(Schema.Struct({ label: Schema.String, run: opaque<() => void>() })),
})

const ToastCardProps = Schema.Struct({ toast: ToastShown })

export const ToastCardEvents = UiSchema.TaggedEnum({ RequestedDismiss: { id: Schema.Number } })

export const ToastCardMessage = UiSchema.TaggedEnum({
	EnteredToast: {},
	LeftToast: {},
	ClickedAction: {},
	CompletedRunToastAction: {},
	ClickedDismiss: {},
	ElapsedDisplayTime: {},
})

export const RunToastAction = Command.make(
	'app/minimalist/RunToastAction',
	{ args: { run: opaque<() => void>() } },
	({ run }) => Effect.sync(run).pipe(Effect.as(ToastCardMessage.CompletedRunToastAction())),
)

/**
 * One toast. It waits while the pointer or focus is on it: leaving starts the full wait again. A new toast is a new
 * card (the parent keys it by id), so the wait starts over.
 */
export const ToastCard = Html.component({
	name: 'ToastCard',
	props: ToastCardProps,
	model: Schema.Struct({ held: Schema.Boolean }),
	message: ToastCardMessage,
	events: ToastCardEvents,
}).make({
	init: () => ({ held: false }),
	update: {
		EnteredToast: ($) => $.evolve({ held: true }),
		LeftToast: ($) => $.evolve({ held: false }),
		ClickedAction: ($) => {
			const { action } = $.props.toast
			return action ? $.run(RunToastAction.make({ run: action.run })) : $.model
		},
		CompletedRunToastAction: ($) => $.emit(ToastCardEvents.RequestedDismiss({ id: $.props.toast.id })),
		ClickedDismiss: ($) => $.emit(ToastCardEvents.RequestedDismiss({ id: $.props.toast.id })),
		ElapsedDisplayTime: ($) => $.emit(ToastCardEvents.RequestedDismiss({ id: $.props.toast.id })),
	},
	subscriptions: ({ model, props }) => [
		!model.held &&
			Subscription.make('display-time', props.toast.action !== undefined, (withAction) =>
				Stream.fromEffect(Effect.sleep(`${withAction ? SHOW_WITH_ACTION_MS : SHOW_MS} millis`)).pipe(
					Stream.map(() => ToastCardMessage.ElapsedDisplayTime()),
				),
			),
	],
	view: (h) => {
		const { toast } = h.props
		return h.div
			.class('toast')
			.on('mouseenter', ToastCardMessage.EnteredToast())
			.on('mouseleave', ToastCardMessage.LeftToast())
			.on('focusin', ToastCardMessage.EnteredToast())
			.on('focusout', ToastCardMessage.LeftToast())
			.children(
				toast.text,
				toast.action
					? h.button
							.attrs({ type: 'button' })
							.on('click', ToastCardMessage.ClickedAction())
							.children(toast.action.label)
					: null,
				h.button
					.attrs({ type: 'button', 'aria-label': 'Dismiss' })
					.class('toast-close')
					.on('click', ToastCardMessage.ClickedDismiss())
					.children(Icon(h, 'X', X, { class: 'i sm' })),
			)
	},
})

const ToastProps = Schema.Struct({ toast: Schema.NullOr(ToastShown) })

export const ToastEvents = UiSchema.TaggedEnum({ RequestedDismissToast: { id: Schema.Number } })

const ToastMessage = UiSchema.TaggedEnum({ RequestedDismissToastCard: { id: Schema.Number } })

/**
 * The app's one toast. The live region stays mounted so screen readers hear each new
 * message, and the toast waits while the pointer or focus is on it. Every toast can be closed.
 * `toast` is the one on screen (`UiProvider`'s), and `RequestedDismissToast` asks to clear it.
 */
export const Toast = Html.component({
	name: 'Toast',
	props: ToastProps,
	model: Schema.Struct({}),
	message: ToastMessage,
	events: ToastEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedDismissToastCard: ($, { id }) => $.emit(ToastEvents.RequestedDismissToast({ id })),
	},
	view: (h) => {
		const { toast } = h.props
		return h.div.attrs({ role: 'status', 'aria-live': 'polite' }).children(
			toast
				? ToastCard(h, {
						key: String(toast.id),
						props: { toast },
						onEmit: { RequestedDismiss: ({ id }) => ToastMessage.RequestedDismissToastCard({ id }) },
					})
				: null,
		)
	},
})
