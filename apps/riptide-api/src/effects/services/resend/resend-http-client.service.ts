import { Config, Context, Effect, Layer } from 'effect'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import type { HttpClientResponse } from 'effect/http/HttpClientResponse'

import { EmailKeyGroup } from '../../../lib/integration-key-groups'
import { readIntegrationKeyGroupStatus } from '../integration-configuration/integration-key-group'
import { ResendTransportError } from './resend-errors'

export type ResendHttpClientApi = {
	readonly execute: (
		request: HttpClientRequest.HttpClientRequest,
	) => Effect.Effect<HttpClientResponse, ResendTransportError>
}

/** The transport for a deployment that can send email: authenticated requests over Effect's HTTP client. */
const makeConfiguredResendHttpClient = Effect.gen(function* () {
	const apiKey = yield* Config.Redacted('RESEND_API_KEY')
	const apiBaseUrl = yield* Config.String('RESEND_API_BASE_URL').pipe(Config.withDefault('https://api.resend.com'))
	const httpClient = yield* HttpClient.HttpClient

	return {
		execute: (request) => {
			const path = resendRequestPathForTelemetry(request.url)
			const attributes = { method: request.method, path_template: path }
			const authedRequest = request.pipe(
				HttpClientRequest.prependUrl(apiBaseUrl),
				HttpClientRequest.bearerToken(apiKey),
				HttpClientRequest.acceptJson,
			)

			return httpClient.execute(authedRequest).pipe(
				Effect.tap((response) =>
					Effect.logInfo('Resend HTTP response').pipe(
						Effect.annotateLogs({ ...attributes, status: response.status }),
					),
				),
				Effect.catchReason(
					'HttpClientError',
					'TransportError',
					(reason) =>
						Effect.fail(
							new ResendTransportError({
								...attributes,
								status: null,
								providerErrorName: null,
								message: reason.description ?? 'Resend transport request failed',
								retryable: true,
								cause: reason.cause ?? new Error('Resend transport request failed without a cause'),
							}),
						),
					(_reasons, error) =>
						Effect.fail(
							new ResendTransportError({
								...attributes,
								status: null,
								providerErrorName: null,
								message: error.reason.description ?? 'Resend HTTP request failed',
								retryable: false,
								cause: error.reason.cause ?? new Error('Resend HTTP request failed without a cause'),
							}),
						),
				),
				Effect.withSpan('resend.http_request', { attributes }),
			)
		},
	} satisfies ResendHttpClientApi
})

/**
 * The transport for a deployment that cannot send email. `ResendService` runs its stand-in there
 * and never calls the transport, so a call is a bug.
 */
const notConfiguredResendHttpClient: ResendHttpClientApi = {
	execute: () => Effect.die(new Error('Email is not set up: ResendHttpClient.execute was called')),
}

/**
 * Authenticated Resend HTTP transport used by Resend API procedures. It follows the same RESEND_*
 * key check as `ResendService`, so it reads the API key only on a deployment that can send email.
 * The check logs nothing; the service logs it.
 */
export class ResendHttpClient extends Context.Service<ResendHttpClient, ResendHttpClientApi>()('ResendHttpClient', {
	make: Effect.gen(function* () {
		const { configured } = yield* readIntegrationKeyGroupStatus(EmailKeyGroup)
		return configured ? yield* makeConfiguredResendHttpClient : notConfiguredResendHttpClient
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}

/** Removes query data and replaces provider identifiers before telemetry sees request paths. */
const resendRequestPathForTelemetry = (url: string): string => {
	const parsed = URL.canParse(url, 'https://resend.local') ? new URL(url, 'https://resend.local') : null
	const path = parsed ? parsed.pathname : (url.split(/[?#]/, 1)[0] ?? '')
	if (/^\/contacts\/[^/]+$/.test(path)) return '/contacts/{identifier}'
	if (/^\/emails\/[^/]+\/cancel$/.test(path)) return '/emails/{id}/cancel'
	return path
}
