import { Effect, Layer } from 'effect'

import { StripeService } from '../../src/effects/services/stripe/stripe.service'

type StripeOperations = typeof StripeService.Service

const unused = (method: keyof StripeOperations) => () => Effect.die(`Unexpected Stripe call: ${method}`)

export function strictStripeEffectLayer(overrides: Partial<StripeOperations>) {
	return Layer.succeed(StripeService, {
		configured: true,
		createCheckoutSession: unused('createCheckoutSession'),
		createProUpgradeCheckoutSession: unused('createProUpgradeCheckoutSession'),
		retrieveCheckoutSession: unused('retrieveCheckoutSession'),
		retrieveSubscription: unused('retrieveSubscription'),
		listCustomerSubscriptions: unused('listCustomerSubscriptions'),
		cancelSubscription: unused('cancelSubscription'),
		listPaidInvoices: unused('listPaidInvoices'),
		findActivePaidProSubscription: unused('findActivePaidProSubscription'),
		findNonCanceledStarterSubscription: unused('findNonCanceledStarterSubscription'),
		syncCustomerBillingToKv: unused('syncCustomerBillingToKv'),
		processWebhook: unused('processWebhook'),
		...overrides,
	} as StripeOperations)
}
