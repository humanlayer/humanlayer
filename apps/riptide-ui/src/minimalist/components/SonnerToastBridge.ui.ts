import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { type ForwardedToast, toForwardedToast } from '@/minimalist/lib/sonner-toasts'

const POLL = '50 millis'

const ToastAction = Schema.Struct({ label: Schema.String, run: opaque<() => void>() })

export const SonnerToastBridgeEvents = UiSchema.TaggedEnum({
	RequestedToast: { text: Schema.String, action: Schema.optional(ToastAction) },
})

export const SonnerToastBridgeMessage = UiSchema.TaggedEnum({
	ReceivedSonnerToast: { text: Schema.String, action: Schema.optional(ToastAction) },
})

// Sonner keeps no subscription outside its React hook, so the toasts it holds are read on a short beat. Each one
// is forwarded once, then dismissed from Sonner, which removes it from `getToasts()` at once.
export const takeSonnerToasts = (): ReadonlyArray<ForwardedToast> => {
	const forwarded: ForwardedToast[] = []
	for (const sonnerToast of toast.getToasts()) {
		if ('dismiss' in sonnerToast) {
			continue
		}
		const next = toForwardedToast(sonnerToast)
		if (next) {
			forwarded.push(next)
		}
		toast.dismiss(sonnerToast.id)
	}
	return forwarded
}

/**
 * Forwards each toast raised through Sonner to the minimalist toast (`RequestedToast`, to be sent to `UiProvider`
 * as `ShowedToast`) and clears it from Sonner, whose own toaster is not drawn in this interface.
 */
export const SonnerToastBridge = Html.component({
	name: 'SonnerToastBridge',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: SonnerToastBridgeMessage,
	events: SonnerToastBridgeEvents,
}).make({
	init: () => ({}),
	update: {
		ReceivedSonnerToast: ($, { text, action }) => $.emit(SonnerToastBridgeEvents.RequestedToast({ text, action })),
	},
	subscriptions: () => [
		Subscription.make(
			'sonner-toasts',
			Stream.tick(POLL).pipe(
				Stream.mapEffect(() => Effect.sync(takeSonnerToasts)),
				Stream.flattenIterable,
				Stream.map(({ text, action }) => SonnerToastBridgeMessage.ReceivedSonnerToast({ text, action })),
			),
		),
	],
	view: (h) => h.text(''),
})
