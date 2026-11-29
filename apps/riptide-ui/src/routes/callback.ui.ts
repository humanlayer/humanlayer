import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'

const CallbackPageMessage = UiSchema.TaggedEnum({
	ChangedAuth: { signedIn: Schema.Boolean, isLoading: Schema.Boolean },
	ClickedTryAgain: {},
})

const GoToSessions = Command.make('app/callback/GoToSessions', { args: {} }, () =>
	navigate({ to: '/sessions' }).pipe(Effect.as(Component.noop)),
)

const GoToSignin = Command.make('app/callback/GoToSignin', { args: {} }, () =>
	navigate({ to: '/auth/signin' }).pipe(Effect.as(Component.noop)),
)

const LogUnableToRedirect = Command.make(
	'app/callback/LogUnableToRedirect',
	{ args: { signedIn: Schema.Boolean, isLoading: Schema.Boolean } },
	({ signedIn, isLoading }) =>
		Effect.log('unable to redirect', { signedIn, isLoading }).pipe(Effect.as(Component.noop)),
)

// The OAuth callback page: once AuthKit reports a user it redirects to /sessions; until then it shows a spinner and a retry button.
export const CallbackPage = Html.component({
	name: 'CallbackPage',
	model: Schema.Struct({}),
	message: CallbackPageMessage,
}).make({
	init: () => ({}),
	update: {
		ChangedAuth: ($, { signedIn, isLoading }) =>
			signedIn && !isLoading
				? $.run(GoToSessions.make({}))
				: $.run(LogUnableToRedirect.make({ signedIn, isLoading })),
		ClickedTryAgain: ($) => $.run(GoToSignin.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user, isLoading }) => ({ signedIn: Boolean(user), isLoading })),
				Stream.changesWith((a, b) => a.signedIn === b.signedIn && a.isLoading === b.isLoading),
				Stream.map(({ signedIn, isLoading }) => CallbackPageMessage.ChangedAuth({ signedIn, isLoading })),
			),
		),
	],
	view: (h) =>
		h.div
			.class('flex h-screen items-center justify-center bg-background')
			.children(
				h.div
					.class('text-center max-w-md px-4')
					.children(
						SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'mx-auto w-8 text-primary' }),
						h.p.class('mt-4 text-muted-foreground').children('Signing in…'),
						Button(h, { variant: 'secondary', class: 'mt-4 w', type: 'button' })
							.on('click', CallbackPageMessage.ClickedTryAgain())
							.children('Try again'),
					),
			),
})
