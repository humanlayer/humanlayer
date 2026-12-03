import { Config, Context, Effect, Layer } from 'effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import type { HttpClientResponse } from 'effect/http/HttpClientResponse'

import { readStripeDeployment } from './stripe-deployment'
import { stripeRequestIdFromResponse } from './stripe-http-response-decoding'
import { BillingNotConfiguredError, StripeTransportError } from './stripe.errors'

export type StripeHttpClientApi = {
	readonly execute: (
		request: HttpClientRequest.HttpClientRequest,
	) => Effect.Effect<HttpClientResponse, StripeTransportError>
}

/** The transport for a deployment with a Stripe account: authenticated requests over Effect's HTTP client. */
const makeConfiguredStripeHttpClient = Effect.gen(function* () {
	const stripeSecretKey = yield* Config.Redacted('STRIPE_SECRET_KEY')
	const stripeApiBaseUrl = yield* Config.String('STRIPE_API_BASE_URL').pipe(
		Config.withDefault('https://api.stripe.com'),
	)
	const httpClient = yield* HttpClient.HttpClient

	return {
		execute: (request) => {
			const path = stripeRequestPathForTelemetry(request.url)
			const attributes = { method: request.method, path }
			const authedRequest = request.pipe(
				HttpClientRequest.prependUrl(stripeApiBaseUrl),
				HttpClientRequest.bearerToken(stripeSecretKey),
			)

			return httpClient.execute(authedRequest).pipe(
				Effect.tap((response) =>
					stripeRequestIdFromResponse(response).pipe(
						Effect.flatMap((requestId) =>
							Effect.logInfo('Stripe HTTP response').pipe(
								Effect.annotateLogs({
									...attributes,
									status: response.status,
									request_id: requestId,
								}),
							),
						),
					),
				),
				Effect.catchReason(
					'HttpClientError',
					'TransportError',
					(_reason, cause) =>
						Effect.fail(new StripeTransportError({ ...attributes, retryable: true, cause })),
					(_reasons, cause) =>
						Effect.fail(new StripeTransportError({ ...attributes, retryable: false, cause })),
				),
				Effect.withSpan('stripe.http_request', { attributes }),
			)
		},
	} satisfies StripeHttpClientApi
})

/**
 * The transport for a deployment with no Stripe account. `StripeService` runs its stand-in there
 * and never sends requests, so a call is a bug and dies.
 */
const notConfiguredStripeHttpClient: StripeHttpClientApi = {
	execute: (request) =>
		Effect.die(
			new BillingNotConfiguredError({
				operation: `http_request ${request.method} ${request.url.split(/[?#]/, 1)[0]}`,
			}),
		),
}

/**
 * Authenticated Stripe HTTP transport used by Stripe API procedures. It follows the same decision
 * as `StripeService`, so it reads the secret key only on a deployment that runs Stripe. The check
 * logs nothing; the service logs it.
 */
export class StripeHttpClient extends Context.Service<StripeHttpClient, StripeHttpClientApi>()('StripeHttpClient', {
	make: Effect.gen(function* () {
		const { stripeConfigured } = yield* readStripeDeployment
		return stripeConfigured ? yield* makeConfiguredStripeHttpClient : notConfiguredStripeHttpClient
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}

/** Removes query and fragment values so telemetry records stable paths without leaking request parameters. */
const stripeRequestPathForTelemetry = (url: string): string => {
	const parsed = URL.canParse(url, 'https://stripe.local') ? new URL(url, 'https://stripe.local') : null
	return parsed ? parsed.pathname : (url.split(/[?#]/, 1)[0] ?? '')
}
