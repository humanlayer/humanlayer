import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { AlertTriangle } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { searchParamStream } from '@/effect-ui/router.ui'

const AuthCallbackMessage = UiSchema.TaggedEnum({
	ChangedAuth: { signedIn: Schema.Boolean, isLoading: Schema.Boolean },
	ChangedCode: { code: Schema.String },
})

const AuthCallbackModel = Schema.Struct({
	signedIn: Schema.Boolean,
	isLoading: Schema.Boolean,
	code: Schema.String,
})

const codeOf = (value: unknown): string => (typeof value === 'string' ? value : '')

const callbackStatus = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex h-screen items-center justify-center')
		.children(
			h.div
				.class('text-center')
				.children(
					SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'mx-auto w-8 text-primary' }),
					h.p.class('mt-4 text-muted-foreground').children('Completing sign in...'),
				),
		)

const signinFailure = <Msg>(h: Html.H<Msg>) =>
	h.div.class('flex min-h-full items-center justify-center p-6').children(
		Card(h, { class: 'w-full max-w-md border-border bg-background p-8 text-center shadow-none' }).children(
			Icon(h, 'AlertTriangle', AlertTriangle, { class: 'mx-auto mb-4 h-12 w-12 text-destructive' }),
			h.h2.class('mb-2 font-mono uppercase tracking-wider').children("We couldn't complete sign-in"),
			h.p
				.class('mb-6 text-sm leading-relaxed text-muted-foreground')
				.children('The sign-in link may have expired or already been used. Start sign-in again to continue.'),
			Button(h, {
				class: 'w-full uppercase tracking-wider',
				element: h.a.attr('href', '/auth/signin'),
			}).children('Try again'),
		),
	)

// The `/auth/callback` page: the sync animation while AuthKit loads, a user is known or there is no `code`; else the failure card.
export const AuthCallbackRoute = Html.component({
	name: 'AuthCallbackRoute',
	model: AuthCallbackModel,
	message: AuthCallbackMessage,
}).make({
	init: () => ({ signedIn: false, isLoading: true, code: '' }),
	update: {
		ChangedAuth: ($, { signedIn, isLoading }) => $.evolve({ signedIn, isLoading }),
		ChangedCode: ($, { code }) => $.evolve({ code }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user, isLoading }) => ({ signedIn: Boolean(user), isLoading })),
				Stream.changesWith((a, b) => a.signedIn === b.signedIn && a.isLoading === b.isLoading),
				Stream.map(({ signedIn, isLoading }) => AuthCallbackMessage.ChangedAuth({ signedIn, isLoading })),
			),
		),
		Subscription.make(
			'code',
			searchParamStream('code').pipe(
				Stream.map((value) => AuthCallbackMessage.ChangedCode({ code: codeOf(value) })),
			),
		),
	],
	view: (h, model) => (model.isLoading || model.signedIn || !model.code ? callbackStatus(h) : signinFailure(h)),
})
