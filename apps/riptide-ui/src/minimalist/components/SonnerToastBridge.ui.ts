import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { type ToastT, toast } from 'sonner'

const POLL = '50 millis'

export interface ForwardedToast {
	text: string
	action?: { label: string; run: () => void }
}

interface ClickAction {
	label: unknown
	onClick: () => void
}

// A React element, told by the tag React puts on every one (19 and the 18 form), so no React import is needed here.
// Toasts raised from the React surfaces the ports host pass elements as the title, description or action.
const REACT_ELEMENT_TAGS: ReadonlyArray<symbol> = [
	Symbol.for('react.transitional.element'),
	Symbol.for('react.element'),
]

function isElementWithProps<Props>(value: unknown): value is { props: Props } {
	return (
		typeof value === 'object' &&
		value !== null &&
		'$$typeof' in value &&
		typeof value.$$typeof === 'symbol' &&
		REACT_ELEMENT_TAGS.includes(value.$$typeof) &&
		'props' in value
	)
}

function plainText(node: unknown): string | null {
	if (typeof node === 'string' || typeof node === 'number') return String(node).trim() || null
	if (typeof node === 'function') return plainText(node())
	if (Array.isArray(node)) return node.map(plainText).filter(Boolean).join(' ') || null
	if (isElementWithProps<{ title?: unknown; children?: unknown }>(node))
		return plainText(node.props.title ?? node.props.children)
	return null
}

function isClickAction(value: unknown): value is ClickAction {
	return (
		typeof value === 'object' &&
		value !== null &&
		'label' in value &&
		'onClick' in value &&
		typeof value.onClick === 'function'
	)
}

function clickActionOf(action: unknown): ClickAction | null {
	if (isClickAction(action)) return action
	if (isElementWithProps<{ action?: unknown }>(action) && isClickAction(action.props.action))
		return action.props.action
	return null
}

function endsWithPunctuation(text: string): boolean {
	return /[.!?…]$/.test(text)
}

function oneLine(title: string, description: string | null): string {
	if (!description) return title
	return `${title}${endsWithPunctuation(title) ? ' ' : '. '}${description}`
}

export function toForwardedToast(sonnerToast: ToastT): ForwardedToast | null {
	const title = plainText(sonnerToast.title)
	if (!title) return null
	const text = oneLine(title, plainText(sonnerToast.description))
	const action = clickActionOf(sonnerToast.action)
	const label = action ? plainText(action.label) : null
	if (!action || !label) return { text }
	return { text, action: { label, run: () => action.onClick() } }
}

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
