import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Check, Copy } from 'lucide'

/** How long the check mark stays after a copy. */
const CONFIRM_MS = 1500

const CopyButtonProps = Schema.Struct({
	text: opaque<() => string>(),
	label: Schema.String,
	className: Schema.optional(Schema.String),
})

export const CopyButtonEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const CopyButtonMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	SucceededCopyText: {},
	FailedCopyText: {},
	ElapsedConfirmation: {},
})

// `text` runs at click time, so it can read the page (a code block's rendered text).
export const CopyText = Command.make(
	'app/minimalist/CopyText',
	{ args: { text: opaque<() => string>() } },
	({ text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text())).pipe(
			Effect.match({
				onSuccess: () => CopyButtonMessage.SucceededCopyText(),
				onFailure: () => CopyButtonMessage.FailedCopyText(),
			}),
		),
)

/**
 * Copy what `text` returns when clicked, and show a check mark for a moment. A failed copy asks the parent for a
 * toast with `RequestedToast`.
 */
export const CopyButton = Html.component({
	name: 'CopyButton',
	props: CopyButtonProps,
	// `copies` counts successes, so a second copy restarts the check mark's timer.
	model: Schema.Struct({ copied: Schema.Boolean, copies: Schema.Number }),
	message: CopyButtonMessage,
	events: CopyButtonEvents,
}).make({
	init: () => ({ copied: false, copies: 0 }),
	update: {
		ClickedCopy: ($) => $.run(CopyText.make({ text: $.props.text })),
		SucceededCopyText: ($) => $.evolve({ copied: true, copies: (count) => count + 1 }),
		FailedCopyText: ($) =>
			$.emit(CopyButtonEvents.RequestedToast({ text: 'Could not copy. Select the text and copy it by hand.' })),
		ElapsedConfirmation: ($) => $.evolve({ copied: false }),
	},
	subscriptions: ({ model }) => [
		model.copied &&
			Subscription.make('confirmation', model.copies, () =>
				Stream.fromEffect(Effect.sleep(`${CONFIRM_MS} millis`)).pipe(
					Stream.map(() => CopyButtonMessage.ElapsedConfirmation()),
				),
			),
	],
	view: (h, model) => {
		const { label, className } = h.props
		return h.button
			.attrs({ type: 'button', title: label, 'aria-label': label })
			.class(className)
			.on('click', CopyButtonMessage.ClickedCopy())
			.children(
				model.copied
					? Icon(h, 'Check', Check, { class: 'i sm' })
					: Icon(h, 'Copy', Copy, { class: 'i sm', strokeWidth: 1.6 }),
			)
	},
})
