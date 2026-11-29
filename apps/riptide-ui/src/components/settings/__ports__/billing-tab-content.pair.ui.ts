import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { BillingTier } from '@humanlayer/ui/components/billing/types'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Schema } from 'effect'

import { BillingTabContentPure } from '../BillingTabContent.ui'

// Fixed clock values so the React and the port draw the same dates.
export const PAIR_PERIOD_END = 1_900_000_000
export const PAIR_SYNCED_AT = 1_800_000_000_000

export const PAIR_LOADED = {
	organizationId: 'org_example',
	rolloutDisplayState: 'billing_enrolled',
	subscriptionStatus: 'active',
	stripeCustomerId: 'cus_example',
	subscriptionId: 'sub_example',
	priceId: 'price_pro_monthly',
	currentPeriodEnd: PAIR_PERIOD_END,
	syncedAt: PAIR_SYNCED_AT,
	activeSeatCount: 3,
	pendingInvitationCount: 1,
	freeCapacity: 5,
	discount: null,
	paymentMethod: null,
	nextInvoice: null,
	promoCode: '',
	isApplyingPromoCode: false,
	promoCodeErrorMessage: null,
} as const

const PairMessage = UiSchema.TaggedEnum({ Noop: {} })

export const BillingPureDemo = Html.component({
	name: 'BillingPureDemo',
	props: Schema.Struct({ which: Schema.Literals(['loading', 'error', 'pro', 'starter']) }),
	model: Schema.Struct({}),
	message: PairMessage,
}).make({
	init: () => ({}),
	update: {
		Noop: ($) => $.model,
	},
	view: (h) => {
		const which = h.props.which
		if (which === 'loading') {
			return BillingTabContentPure(h, { state: 'loading' })
		}
		if (which === 'error') {
			return BillingTabContentPure(h, { state: 'error', error: 'Failed to load billing information.' })
		}
		const tier: BillingTier = which
		return BillingTabContentPure(h, {
			...PAIR_LOADED,
			state: 'loaded',
			tier,
			children: [Button(h, { variant: 'outline' }).children('Manage subscription')],
			onPromoCodeChange: () => PairMessage.Noop(),
			onApplyPromoCode: PairMessage.Noop(),
		})
	},
})
