import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Effect, Schema } from 'effect'

import { buildBillingSearchParams } from '@/domains/billing/redirect'
import { buildNavigationDeepLink } from '@/domains/deep-links/handler'
import { navigate } from '@/effect-ui/router.ui'

const BillingSearch = Schema.Struct({
	billing: Schema.optional(Schema.String),
	billing_error: Schema.optional(Schema.String),
})

const BillingReturnPageMessage = UiSchema.TaggedEnum({
	CompletedWaitForDeepLink: {},
})

const OpenDeepLink = Command.make('app/billing/OpenDeepLink', { args: { search: BillingSearch } }, ({ search }) =>
	Effect.sync(() => {
		window.location.href = buildNavigationDeepLink('settings/billing', buildBillingSearchParams(search))
	}).pipe(Effect.as(Component.noop)),
)

const WaitForDeepLink = Command.make('app/billing/WaitForDeepLink', { args: {} }, () =>
	Effect.sleep('2 seconds').pipe(Effect.as(BillingReturnPageMessage.CompletedWaitForDeepLink())),
)

const NavigateToBilling = Command.make(
	'app/billing/NavigateToBilling',
	{ args: { search: BillingSearch } },
	({ search }) => navigate({ to: '/settings/billing', search }).pipe(Effect.as(Component.noop)),
)

// Tries the desktop app's deep link; if the page is still here two seconds later, continues to billing in the browser.
export const BillingReturnPage = Html.component({
	name: 'BillingReturnPage',
	props: Schema.Struct({ search: BillingSearch }),
	model: Schema.Struct({ isAttemptingDeepLink: Schema.Boolean }),
	message: BillingReturnPageMessage,
}).make({
	init: ($) =>
		$.set({ isAttemptingDeepLink: true }).run(
			OpenDeepLink.make({ search: $.props.search }),
			WaitForDeepLink.make({}),
		),
	update: {
		CompletedWaitForDeepLink: ($) =>
			$.evolve({ isAttemptingDeepLink: false }).run(NavigateToBilling.make({ search: $.props.search })),
	},
	view: (h, model) =>
		model.isAttemptingDeepLink
			? h.div.class('flex min-h-screen items-center justify-center p-6').children(
					Card(h, { class: 'max-w-md p-8 text-center' }).children(
						SyncGridAnimation(h, {
							variant: 'snake',
							speed: 120,
							class: 'mx-auto mb-4 w-12 text-muted-foreground',
						}),
						h.h2.class('mb-2 font-mono uppercase tracking-wider').children('Opening in HumanLayer…'),
						h.p
							.class('text-sm text-muted-foreground')
							.children('If the app does not open, you will be redirected to billing in the browser.'),
					),
				)
			: h.text(''),
})
