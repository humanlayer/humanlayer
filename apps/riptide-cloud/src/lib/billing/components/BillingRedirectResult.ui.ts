import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { getBillingErrorMessage, getBillingSuccessMessage } from '../redirect'

export const BillingRedirectResultProps = Schema.Struct({
	billing: Schema.UndefinedOr(Schema.String),
	billingError: Schema.UndefinedOr(Schema.String),
})

export const BillingRedirectResultEvents = UiSchema.TaggedEnum({ Handled: {} })

const BillingRedirectResultMessage = UiSchema.TaggedEnum({
	StartedRedirectResult: {},
	ShowedRedirectToast: {},
})

// Toast the redirect's outcome, once. Nothing to show sends nothing.
export const ShowRedirectToast = Command.make(
	'cloud/billing/ShowRedirectToast',
	{ args: { billing: Schema.UndefinedOr(Schema.String), billingError: Schema.UndefinedOr(Schema.String) } },
	({ billing, billingError }) =>
		Effect.sync(() => {
			const errorMessage = getBillingErrorMessage(billingError)
			const successMessage = getBillingSuccessMessage(billing)
			if (errorMessage) {
				toast.error(errorMessage)
			} else if (successMessage) {
				toast.success(successMessage)
			}
			return errorMessage || successMessage ? BillingRedirectResultMessage.ShowedRedirectToast() : Component.noop
		}),
)

// Draws nothing. Shows the toast for `?billing=` / `?billing_error=` once when it appears, then emits `Handled`.
export const BillingRedirectResult = Html.component({
	name: 'BillingRedirectResult',
	props: BillingRedirectResultProps,
	model: Schema.Struct({}),
	message: BillingRedirectResultMessage,
	events: BillingRedirectResultEvents,
}).make({
	init: () => ({}),
	update: {
		StartedRedirectResult: ($) =>
			$.run(ShowRedirectToast.make({ billing: $.props.billing, billingError: $.props.billingError })),
		ShowedRedirectToast: ($) => $.emit(BillingRedirectResultEvents.Handled()),
	},
	subscriptions: () => [
		Subscription.make('redirect-result', Stream.make(BillingRedirectResultMessage.StartedRedirectResult())),
	],
	view: (h) => h.text(''),
})
