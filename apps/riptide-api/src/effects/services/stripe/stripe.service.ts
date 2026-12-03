import { Cause, Config, Context, Effect, Layer } from 'effect'

import { Sentry } from '../../../instrument'
import { cancelSubscription } from './procedures/cancel-subscription'
import { createCheckoutSession } from './procedures/create-checkout-session'
import { createProUpgradeCheckoutSession } from './procedures/create-pro-upgrade-checkout-session'
import { listCustomerSubscriptions } from './procedures/list-customer-subscriptions'
import { listPaidInvoices } from './procedures/list-paid-invoices'
import { retrieveCheckoutSession } from './procedures/retrieve-checkout-session'
import { retrieveSubscription } from './procedures/retrieve-subscription'
import { synchronizeStripeCustomerBillingCache } from './stripe-billing-sync'
import { loadStripeDeployment } from './stripe-deployment'
import {
	narrowCheckoutSessionRetrieveErrors,
	narrowProviderErrors,
	narrowSubscriptionCancelErrors,
	narrowSubscriptionRetrieveErrors,
	observeStripeErrors,
} from './stripe-error-handling'
import { decodeStripeServiceInput } from './stripe-service-input'
import { parseVerifiedWebhook } from './stripe-webhook'
import { makeStripeWebhookSignatureVerifier } from './stripe-webhook-signature-verifier'
import { BillingNotConfiguredError } from './stripe.errors'
import {
	type StripeServiceApi,
	CancelSubscriptionInput,
	CreateCheckoutSessionInput,
	CreateProUpgradeCheckoutSessionInput,
	ListCustomerSubscriptionsInput,
	ListPaidInvoicesInput,
	RetrieveCheckoutSessionInput,
	RetrieveSubscriptionInput,
	SyncCustomerBillingToKvInput,
} from './stripe.types'

/** The Stripe service for a deployment with a Stripe account. Reads every STRIPE_* key. */
const makeConfiguredStripeService = Effect.gen(function* () {
	const proPriceId = yield* Config.String('STRIPE_PRICE_PRO')
	const starterPriceId = yield* Config.String('STRIPE_PRICE_STARTER')
	const stripeApiKey = yield* Config.Redacted('STRIPE_SECRET_KEY')
	const stripeWebhookSecret = yield* Config.Redacted('STRIPE_WEBHOOK_SECRET')
	const webhookSignatureVerifier = makeStripeWebhookSignatureVerifier({
		apiKey: stripeApiKey,
		webhookSecret: stripeWebhookSecret,
	})

	const syncCustomerBillingToKv = (rawInput: SyncCustomerBillingToKvInput) =>
		Effect.gen(function* () {
			const input = yield* decodeStripeServiceInput(
				SyncCustomerBillingToKvInput,
				rawInput,
				'sync_customer_billing_to_kv',
			)
			const attributes = { customer_id: input.customerId }
			yield* Effect.annotateCurrentSpan(attributes)
			return yield* synchronizeStripeCustomerBillingCache(input)
		}).pipe(
			Effect.tap((cache) =>
				Effect.logInfo('Stripe customer billing synced to KV').pipe(
					Effect.annotateLogs({
						customer_id: cache.customerId,
						organization_id: cache.organizationId,
						subscription_id: cache.subscriptionId,
						status: cache.status,
					}),
				),
			),
			Effect.withSpan('stripe_service.sync_customer_billing_to_kv'),
		)

	return {
		configured: true,
		processWebhook: (input) =>
			Effect.gen(function* () {
				const verifiedEvent = yield* webhookSignatureVerifier.constructWebhookEvent(input)
				const event = yield* parseVerifiedWebhook(verifiedEvent)
				if (!event.tracked) {
					yield* Effect.logInfo('Ignoring untracked Stripe webhook').pipe(
						Effect.annotateLogs({ event_id: event.eventId, event_type: event.eventType }),
					)
					return { received: true } as const
				}
				const cache = yield* syncCustomerBillingToKv({ customerId: event.customerId })
				yield* Effect.logInfo('Stripe webhook billing cache synchronized').pipe(
					Effect.annotateLogs({
						event_id: event.eventId,
						event_type: event.eventType,
						customer_id: event.customerId,
						organization_id: cache.organizationId,
					}),
				)
				return { received: true } as const
			}).pipe(
				Effect.tapError((error) =>
					Effect.fail(error).pipe(
						Effect.catchTag('StripeWebhookSignatureError', () => Effect.void),
						Effect.catchTag('StripeWebhookPayloadError', () => Effect.void),
						observeStripeErrors('process_webhook', {}),
						Effect.ignore,
					),
				),
				Effect.catchCause((cause) => {
					if (!Cause.hasDies(cause)) return Effect.failCause(cause)
					return Effect.logError('Stripe webhook defect', cause).pipe(
						Effect.tap(() =>
							Effect.sync(() =>
								Sentry.captureException(cause, { tags: { error_type: 'stripe_webhook_defect' } }),
							),
						),
						Effect.flatMap(() => Effect.failCause(cause)),
					)
				}),
				Effect.withSpan('stripe_service.process_webhook'),
			),
		createCheckoutSession: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					CreateCheckoutSessionInput,
					rawInput,
					'create_checkout_session',
				)
				const attributes = {
					customer_id: input.customerId,
					organization_id: input.organizationId,
				}
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* createCheckoutSession(input, proPriceId).pipe(
					observeStripeErrors('create_checkout_session', attributes),
					narrowProviderErrors('create_checkout_session'),
				)
			}).pipe(Effect.withSpan('stripe_service.create_checkout_session')),
		createProUpgradeCheckoutSession: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					CreateProUpgradeCheckoutSessionInput,
					rawInput,
					'create_pro_upgrade_checkout_session',
				)
				const attributes = {
					customer_id: input.customerId,
					organization_id: input.organizationId,
				}
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* createProUpgradeCheckoutSession(input, proPriceId).pipe(
					observeStripeErrors('create_pro_upgrade_checkout_session', attributes),
					narrowProviderErrors('create_pro_upgrade_checkout_session'),
				)
			}).pipe(Effect.withSpan('stripe_service.create_pro_upgrade_checkout_session')),
		retrieveCheckoutSession: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					RetrieveCheckoutSessionInput,
					rawInput,
					'retrieve_checkout_session',
				)
				const attributes = { checkout_session_id: input.sessionId }
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* retrieveCheckoutSession(input).pipe(
					observeStripeErrors('retrieve_checkout_session', attributes),
					narrowCheckoutSessionRetrieveErrors(input.sessionId),
				)
			}).pipe(Effect.withSpan('stripe_service.retrieve_checkout_session')),
		retrieveSubscription: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					RetrieveSubscriptionInput,
					rawInput,
					'retrieve_subscription',
				)
				const attributes = { subscription_id: input.subscriptionId }
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* retrieveSubscription(input).pipe(
					observeStripeErrors('retrieve_subscription', attributes),
					narrowSubscriptionRetrieveErrors(input.subscriptionId),
				)
			}).pipe(Effect.withSpan('stripe_service.retrieve_subscription')),
		listCustomerSubscriptions: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					ListCustomerSubscriptionsInput,
					rawInput,
					'list_customer_subscriptions',
				)
				const attributes = { customer_id: input.customerId }
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* listCustomerSubscriptions(input).pipe(
					observeStripeErrors('list_customer_subscriptions', attributes),
					narrowProviderErrors('list_customer_subscriptions'),
				)
			}).pipe(Effect.withSpan('stripe_service.list_customer_subscriptions')),
		cancelSubscription: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(CancelSubscriptionInput, rawInput, 'cancel_subscription')
				const attributes = { subscription_id: input.subscriptionId }
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* cancelSubscription(input).pipe(
					observeStripeErrors('cancel_subscription', attributes),
					narrowSubscriptionCancelErrors(input.subscriptionId),
					Effect.catchTag('StripeSubscriptionAlreadyGoneError', (error) =>
						Effect.logWarning('Stripe subscription already gone during cancel').pipe(
							Effect.annotateLogs({
								subscription_id: error.subscriptionId,
								request_id: error.requestId,
							}),
							Effect.flatMap(() => Effect.fail(error)),
						),
					),
				)
			}).pipe(Effect.withSpan('stripe_service.cancel_subscription')),
		listPaidInvoices: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(ListPaidInvoicesInput, rawInput, 'list_paid_invoices')
				const attributes = {
					customer_id: input.customerId,
					subscription_id: input.subscriptionId,
				}
				yield* Effect.annotateCurrentSpan(attributes)
				return yield* listPaidInvoices(input).pipe(
					observeStripeErrors('list_paid_invoices', attributes),
					narrowProviderErrors('list_paid_invoices'),
				)
			}).pipe(Effect.withSpan('stripe_service.list_paid_invoices')),
		findActivePaidProSubscription: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					ListCustomerSubscriptionsInput,
					rawInput,
					'find_active_paid_pro_subscription',
				)
				const attributes = { customer_id: input.customerId }
				yield* Effect.annotateCurrentSpan(attributes)
				const subscriptions = yield* listCustomerSubscriptions(input).pipe(
					observeStripeErrors('find_active_paid_pro_subscription', attributes),
					narrowProviderErrors('find_active_paid_pro_subscription'),
				)
				const proSubscription = subscriptions.find(
					(subscription) => subscription.status === 'active' && subscription.priceIds.includes(proPriceId),
				)
				if (!proSubscription) return null

				const paidInvoices = yield* listPaidInvoices({
					customerId: input.customerId,
					subscriptionId: proSubscription.id,
				}).pipe(
					observeStripeErrors('find_active_paid_pro_subscription', {
						...attributes,
						subscription_id: proSubscription.id,
					}),
					narrowProviderErrors('find_active_paid_pro_subscription'),
				)
				return paidInvoices.length > 0 ? { subscriptionId: proSubscription.id } : null
			}).pipe(Effect.withSpan('stripe_service.find_active_paid_pro_subscription')),
		findNonCanceledStarterSubscription: (rawInput) =>
			Effect.gen(function* () {
				const input = yield* decodeStripeServiceInput(
					ListCustomerSubscriptionsInput,
					rawInput,
					'find_non_canceled_starter_subscription',
				)
				const attributes = { customer_id: input.customerId }
				yield* Effect.annotateCurrentSpan(attributes)
				const subscriptions = yield* listCustomerSubscriptions(input).pipe(
					observeStripeErrors('find_non_canceled_starter_subscription', attributes),
					narrowProviderErrors('find_non_canceled_starter_subscription'),
				)
				const starterSubscription = subscriptions.find(
					(subscription) =>
						subscription.status !== 'canceled' && subscription.priceIds.includes(starterPriceId),
				)
				return starterSubscription ? { subscriptionId: starterSubscription.id } : null
			}).pipe(Effect.withSpan('stripe_service.find_non_canceled_starter_subscription')),
		syncCustomerBillingToKv,
	} satisfies StripeServiceApi
})

/**
 * The Stripe service for a deployment with billing enforcement off and no Stripe account. Every
 * method fails with `BillingNotConfiguredError`. With enforcement off, the billing middlewares
 * and entitlement checks never reach Stripe, so this only answers paths that do not check the
 * flag.
 */
const notConfiguredStripeService: StripeServiceApi = {
	configured: false,
	createCheckoutSession: () => failBillingNotConfigured('create_checkout_session'),
	createProUpgradeCheckoutSession: () => failBillingNotConfigured('create_pro_upgrade_checkout_session'),
	retrieveCheckoutSession: () => failBillingNotConfigured('retrieve_checkout_session'),
	retrieveSubscription: () => failBillingNotConfigured('retrieve_subscription'),
	listCustomerSubscriptions: () => failBillingNotConfigured('list_customer_subscriptions'),
	cancelSubscription: () => failBillingNotConfigured('cancel_subscription'),
	listPaidInvoices: () => failBillingNotConfigured('list_paid_invoices'),
	findActivePaidProSubscription: () => failBillingNotConfigured('find_active_paid_pro_subscription'),
	findNonCanceledStarterSubscription: () => failBillingNotConfigured('find_non_canceled_starter_subscription'),
	syncCustomerBillingToKv: () => failBillingNotConfigured('sync_customer_billing_to_kv'),
	processWebhook: () => failBillingNotConfigured('process_webhook'),
}

/**
 * Stripe for this deployment. With billing enforcement on, or every STRIPE_* key set, it runs
 * against Stripe (a missing key then stops startup naming it); otherwise it is a stand-in whose
 * methods fail with `BillingNotConfiguredError`.
 */
export class StripeService extends Context.Service<StripeService, StripeServiceApi>()('StripeService', {
	make: Effect.gen(function* () {
		const { stripeConfigured } = yield* loadStripeDeployment
		return stripeConfigured ? yield* makeConfiguredStripeService : notConfiguredStripeService
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}

function failBillingNotConfigured(operation: string) {
	return Effect.fail(new BillingNotConfiguredError({ operation })).pipe(
		Effect.withSpan(`stripe_service.${operation}`, { attributes: { stripe_configured: false } }),
	)
}
