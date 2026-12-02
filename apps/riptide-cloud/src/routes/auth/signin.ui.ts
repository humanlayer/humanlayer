import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { captureException } from '@/integrations/sentry/sentry'
import { captureAuthReturnToHref, storeAuthReturnTo } from '@/utils/auth-route-state'

const SigninMessage = UiSchema.TaggedEnum({
	ChangedAuthLoading: { isLoading: Schema.Boolean },
	ClickedTryAgain: {},
	FailedSignIn: { error: Schema.String },
})

// Stores the `returnTo` route, then opens AuthKit's sign-in; a rejection is reported and shown as the page's error.
const startSignIn = (searchParams: URLSearchParams) =>
	Effect.gen(function* () {
		const organizationId = searchParams.get('organizationId') ?? undefined
		const returnTo = searchParams.get('returnTo')
		if (returnTo) {
			storeAuthReturnTo(captureAuthReturnToHref(returnTo))
		}
		return yield* Effect.tryPromise(() => readBridge(AuthBridge).signIn({ organizationId })).pipe(
			Effect.tapError(({ cause: err }) =>
				Effect.logError('Sign in failed:', err).pipe(
					Effect.andThen(
						Effect.sync(() => {
							captureException(err instanceof Error ? err : new Error('Sign in failed'), {
								action: 'signIn',
							})
						}),
					),
				),
			),
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => SigninMessage.FailedSignIn({ error: 'Failed to sign in. Please try again.' }),
			}),
		)
	})

// The React `SigninReady` mount effect: surface an OAuth error, wait out a code/state callback, else sign in.
const AutoSignIn = Command.make('cloud/auth/AutoSignIn', { args: {} }, () =>
	Effect.suspend(() => {
		const searchParams = new URLSearchParams(window.location.search)
		if (searchParams.has('error')) {
			return Effect.succeed(
				SigninMessage.FailedSignIn({ error: searchParams.get('error_description') || 'Authentication failed' }),
			)
		}
		// Don't auto-redirect if we have code/state params being processed
		if (searchParams.has('code') || searchParams.has('state')) {
			return Effect.succeed(Component.noop)
		}
		return startSignIn(searchParams)
	}),
)

const RetrySignIn = Command.make('cloud/auth/RetrySignIn', { args: {} }, () =>
	Effect.suspend(() => startSignIn(new URLSearchParams(window.location.search))),
)

// The `/auth/signin` page. `SigninReady` mounted whenever AuthKit finished loading: each time `isLoading` turns false
// the auto sign-in runs again, as the remounted component's effect did.
export const AuthSigninRoute = Html.component({
	name: 'AuthSigninRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ isLoading: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: SigninMessage,
	restore: false,
}).make({
	init: () => ({ isLoading: true, error: null }),
	update: {
		ChangedAuthLoading: ($, { isLoading }) =>
			$.model.isLoading === isLoading
				? $.evolve({})
				: isLoading
					? $.evolve({ isLoading })
					: $.evolve({ isLoading }).run(AutoSignIn.make({})),
		ClickedTryAgain: ($) => $.evolve({ error: null }).run(RetrySignIn.make({})),
		FailedSignIn: ($, { error }) => $.evolve({ error }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth-loading',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ isLoading }) => isLoading),
				Stream.changes,
				Stream.map((isLoading) => SigninMessage.ChangedAuthLoading({ isLoading })),
			),
		),
	],
	view: (h, model) => {
		if (!model.isLoading && model.error) {
			return h.div
				.class('flex h-screen items-center justify-center')
				.children(
					h.div
						.class('text-center max-w-md px-4 space-y-4')
						.children(
							h.p.class('text-destructive').children(model.error),
							Button(h, { variant: 'secondary' })
								.on('click', SigninMessage.ClickedTryAgain())
								.children('Try again'),
						),
				)
		}
		return h.div
			.class('flex h-screen items-center justify-center')
			.children(
				h.div
					.class('text-center max-w-md px-4 space-y-4')
					.children(
						SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'mx-auto w-8 text-primary' }),
						h.p.class('text-muted-foreground').children('Redirecting to sign in...'),
					),
			)
	},
})
