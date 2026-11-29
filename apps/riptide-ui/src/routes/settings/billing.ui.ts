import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { BillingTabContent } from '@/components/settings/BillingTabContent.ui'
import { redirectIfSettingsSectionHidden } from '@/components/settings/settings-sections.ui'
import { BillingRedirectResult } from '@/domains/billing/BillingRedirectResult.ui'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate, searchParamStream } from '@/effect-ui/router.ui'

const BillingSettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedBilling: { billing: Schema.NullOr(Schema.String) },
	ChangedBillingError: { billingError: Schema.NullOr(Schema.String) },
	HandledRedirectResult: {},
})

// `normalizeBillingRedirectSearch` leaves each param a string or undefined.
const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

// `void queryClient.invalidateQueries({ queryKey: api.auth.admin.billing.info.key() })`, then clear the redirect params.
const FinishBillingRedirect = Command.make('app/billing/FinishBillingRedirect', { args: {} }, () =>
	Effect.suspend(() => {
		const { queryClient: api } = readApi()
		void readQueryClient().invalidateQueries({ queryKey: api.auth.admin.billing.info.key() })
		return navigate({ to: '/settings/billing', search: {}, replace: true })
	}).pipe(Effect.as(Component.noop)),
)

// `useRedirectIfSettingsSectionHidden('billing')`, once when the route mounts.
const RedirectIfBillingHidden = Command.make('app/billing/RedirectIfBillingHidden', { args: {} }, () =>
	redirectIfSettingsSectionHidden('billing').pipe(Effect.as(Component.noop)),
)

// The billing tab, with the toast for a `?billing=` or `?billing_error=` return from Stripe. The redirect result draws nothing; when it has shown its toast the params are cleared.
// A `contents` box encloses both, which React drew as a fragment.
export const BillingSettingsRoute = Html.component({
	name: 'BillingSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		billing: Schema.NullOr(Schema.String),
		billingError: Schema.NullOr(Schema.String),
	}),
	message: BillingSettingsRouteMessage,
}).make({
	init: ($) => $.set({ billing: null, billingError: null }).run(RedirectIfBillingHidden.make({})),
	update: {
		ChangedBilling: ($, { billing }) => $.evolve({ billing }),
		ChangedBillingError: ($, { billingError }) => $.evolve({ billingError }),
		HandledRedirectResult: ($) => $.run(FinishBillingRedirect.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'billing',
			searchParamStream('billing').pipe(
				Stream.map((value) => BillingSettingsRouteMessage.ChangedBilling({ billing: stringOrNull(value) })),
			),
		),
		Subscription.make(
			'billing-error',
			searchParamStream('billing_error').pipe(
				Stream.map((value) =>
					BillingSettingsRouteMessage.ChangedBillingError({ billingError: stringOrNull(value) }),
				),
			),
		),
	],
	view: (h, { billing, billingError }) =>
		h.div.class('contents').children(
			billing || billingError
				? BillingRedirectResult(h, {
						key: `${billing ?? ''}:${billingError ?? ''}`,
						props: { billing: billing ?? undefined, billingError: billingError ?? undefined },
						onEmit: { Handled: () => BillingSettingsRouteMessage.HandledRedirectResult() },
					})
				: null,
			BillingTabContent(h, { props: {} }),
		),
})
