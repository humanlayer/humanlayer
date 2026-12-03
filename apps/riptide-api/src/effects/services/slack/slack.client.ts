import { Config, Context, Effect, Layer, Redacted } from 'effect'

import { Sentry } from '../../../instrument'
import { SlackKeyGroup } from '../../../lib/integration-key-groups'
import { readIntegrationKeyGroupStatus } from '../integration-configuration/integration-key-group'
import { chatPostMessage } from './operations/chat-post-message'
import { conversationsList } from './operations/conversations-list'
import { oauthV2Access } from './operations/oauth-v2-access'
import { SlackHttpClient } from './slack-http-client.service'
import { loadSlackOAuthRedirectUrl } from './slack.oauth'
import type { SlackChannel, SlackSdkClient } from './slack.types'

const observeSlackProviderFailure = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	effect.pipe(
		Effect.tapError((error) => Effect.logError('Slack provider operation failed', error)),
		Effect.tapError((error) => Effect.sync(() => Sentry.captureException(error))),
	)

/** The client for a deployment with a Slack app. Reads the app's OAuth credentials. */
const makeConfiguredSlackProviderClient = Effect.gen(function* () {
	const clientId = yield* Config.String('SLACK_CLIENT_ID')
	const clientSecret = yield* Config.Redacted('SLACK_CLIENT_SECRET')
	const oauthRedirectUrl = yield* loadSlackOAuthRedirectUrl
	const slackHttp = yield* SlackHttpClient
	const provideHttp = <A, E>(effect: Effect.Effect<A, E, SlackHttpClient>) =>
		// eslint-disable-next-line anti-slop/no-reprovide-ambient-service -- The provider client closes over the application-scoped transport so its public methods have no transport requirement.
		effect.pipe(Effect.provideService(SlackHttpClient, slackHttp), observeSlackProviderFailure)

	const paginateChannels = (
		botToken: Redacted.Redacted<string>,
		cursor?: string,
		seenCursors = new Set<string>(),
	): ReturnType<SlackSdkClient['paginateChannels']> =>
		provideHttp(conversationsList({ botToken, cursor })).pipe(
			Effect.flatMap((response) => {
				const channels: readonly SlackChannel[] = response.channels.map((channel) => ({
					id: channel.id,
					name: channel.name,
					isPrivate: channel.is_private,
				}))
				const nextCursor = response.response_metadata?.next_cursor?.trim()
				if (!nextCursor || seenCursors.has(nextCursor)) return Effect.succeed(channels)
				const nextSeenCursors = new Set(seenCursors)
				nextSeenCursors.add(nextCursor)
				return paginateChannels(botToken, nextCursor, nextSeenCursors).pipe(
					Effect.map((next) => [...channels, ...next]),
				)
			}),
		)

	return {
		exchangeOAuthCode: ({ code }) =>
			provideHttp(
				oauthV2Access({
					clientId,
					clientSecret,
					code: Redacted.make(code),
					redirectUri: oauthRedirectUrl,
				}),
			),
		postMessage: (input) => provideHttp(chatPostMessage(input)).pipe(Effect.map(({ ts }) => ({ ts }))),
		paginateChannels,
	} satisfies SlackSdkClient
})

/**
 * The client for a deployment with no Slack app. `SlackService` runs its stand-in there and never
 * calls the client, so a call is a bug.
 */
const notConfiguredSlackProviderClient: SlackSdkClient = {
	exchangeOAuthCode: () =>
		Effect.die(new Error('Slack is not set up: SlackProviderClient.exchangeOAuthCode was called')),
	postMessage: () => Effect.die(new Error('Slack is not set up: SlackProviderClient.postMessage was called')),
	paginateChannels: () =>
		Effect.die(new Error('Slack is not set up: SlackProviderClient.paginateChannels was called')),
}

/**
 * The Slack Web API client. It follows the same SLACK_* key check as `SlackService`, so it reads
 * the Slack app's credentials only on a deployment that has one. The check logs nothing; the
 * service logs it.
 */
export class SlackProviderClient extends Context.Service<SlackProviderClient, SlackSdkClient>()('SlackProviderClient', {
	make: Effect.gen(function* () {
		const { configured } = yield* readIntegrationKeyGroupStatus(SlackKeyGroup)
		return configured ? yield* makeConfiguredSlackProviderClient : notConfiguredSlackProviderClient
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}
