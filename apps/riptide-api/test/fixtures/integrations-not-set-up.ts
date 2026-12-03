import { ConfigProvider, Effect, Layer } from 'effect'
import * as HttpClient from 'effect/http/HttpClient'

import { GitHubService } from '../../src/effects/services/github/github.service'
import { ResendHttpClient } from '../../src/effects/services/resend/resend-http-client.service'
import { ResendService } from '../../src/effects/services/resend/resend.service'
import { StripeHttpClient } from '../../src/effects/services/stripe/stripe-http-client.service'
import { StripeService } from '../../src/effects/services/stripe/stripe.service'
import { slackServiceLayer } from './slack-service-layer'

/** A deployment with no integration keys and billing enforcement off. */
const noIntegrationKeysConfig = ConfigProvider.layer(ConfigProvider.fromUnknown({}))

/** No stand-in sends a request, so any call is a test bug. */
const unusedHttpClient = Layer.succeed(
	HttpClient.HttpClient,
	HttpClient.make((request) => Effect.die(`Unexpected HTTP request: ${request.method} ${request.url}`)),
)

const noKeysEnvironment = Layer.mergeAll(noIntegrationKeysConfig, unusedHttpClient)

/**
 * Each production layer built with no keys set, so each service picks its "not set up" stand-in
 * the same way startup does.
 */
export const slackNotSetUpLayer = slackServiceLayer.pipe(Layer.provide(noKeysEnvironment), Layer.orDie)

export const gitHubNotSetUpLayer = GitHubService.layer.pipe(Layer.provide(noKeysEnvironment), Layer.orDie)

export const resendNotSetUpLayer = ResendService.layer.pipe(
	Layer.provide(ResendHttpClient.layer),
	Layer.provide(noKeysEnvironment),
	Layer.orDie,
)

export const stripeNotSetUpLayer = StripeService.layer.pipe(
	Layer.provideMerge(StripeHttpClient.layer),
	Layer.provide(noKeysEnvironment),
	Layer.orDie,
)
