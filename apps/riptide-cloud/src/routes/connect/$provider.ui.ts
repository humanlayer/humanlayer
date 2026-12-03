import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideClient } from '@humanlayer/riptide-api-contract/types/client'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Effect, Schema, Stream } from 'effect'

import type { ConnectResultStatus } from '@/components/ConnectResultView.ui'
import { ConnectResultView } from '@/components/ConnectResultView.ui'
import { pathParamStream, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { buildDesktopFocusDeepLink } from '@/lib/deep-link'

import { isConnectProvider } from './$provider'

type RouterState = Parameters<Parameters<typeof routerStateStream>[0]>[0]

// The deepest match's search, which `validateSearch` has already defaulted (unknown status -> `unavailable`, unknown client -> `cloud`).
const validatedSearch = (state: RouterState): Readonly<Record<string, string | undefined>> | undefined =>
	// SAFETY: `connectSearchSchema` guarantees `status` and `client` are strings.
	state.matches.at(-1)?.search as Readonly<Record<string, string | undefined>> | undefined

const statusOf = (state: RouterState) => validatedSearch(state)?.status ?? 'unavailable'
const clientOf = (state: RouterState) => validatedSearch(state)?.client ?? 'cloud'

const ConnectProviderMessage = UiSchema.TaggedEnum({
	ChangedProvider: { provider: Schema.String },
	ChangedStatus: { status: Schema.String },
	ChangedClient: { client: Schema.String },
	ClickedBackToApp: {},
})

// The desktop app stayed on the user's in-progress form, so focus it without routing.
const BackToApp = Command.make('cloud/connect/BackToApp', { args: {} }, () =>
	Effect.sync(() => {
		window.location.href = buildDesktopFocusDeepLink()
	}).pipe(Effect.as(Component.noop)),
)

// The `/connect/$provider` page: the terminal screen of a provider OAuth round trip.
export const ConnectProviderRoute = Html.component({
	name: 'ConnectProviderRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ provider: Schema.String, status: Schema.String, client: Schema.String }),
	message: ConnectProviderMessage,
	restore: false,
}).make({
	init: () => {
		const state = readRouter().state
		// SAFETY: this route's only path param is `provider`, a string.
		const params = state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined
		return { provider: params?.provider ?? '', status: statusOf(state), client: clientOf(state) }
	},
	update: {
		ChangedProvider: ($, { provider }) => $.evolve({ provider }),
		ChangedStatus: ($, { status }) => $.evolve({ status }),
		ChangedClient: ($, { client }) => $.evolve({ client }),
		ClickedBackToApp: ($) => $.evolve({}).run(BackToApp.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'connect-provider',
			pathParamStream('provider').pipe(
				Stream.map((provider) => ConnectProviderMessage.ChangedProvider({ provider: provider ?? '' })),
			),
		),
		Subscription.make(
			'connect-status',
			routerStateStream(statusOf).pipe(Stream.map((status) => ConnectProviderMessage.ChangedStatus({ status }))),
		),
		Subscription.make(
			'connect-client',
			routerStateStream(clientOf).pipe(Stream.map((client) => ConnectProviderMessage.ChangedClient({ client }))),
		),
	],
	view: (h, model) => {
		const { provider } = model
		if (!isConnectProvider(provider)) {
			return h.div.class('flex min-h-full items-center justify-center p-6').children(
				Card(h, {
					class: 'w-full max-w-md border-border bg-background p-8 text-center shadow-none',
				}).children(
					h.h2.class('mb-2 font-mono uppercase tracking-wider').children('Unknown Integration'),
					h.p
						.class('text-sm leading-relaxed text-muted-foreground')
						.children(`There is no "${provider}" integration to connect.`),
				),
			)
		}

		return ConnectResultView(h, {
			provider,
			// SAFETY: `validateSearch` defaults any other status to `unavailable`.
			status: model.status as ConnectResultStatus,
			// SAFETY: `validateSearch` defaults any other client to `cloud`.
			client: model.client as RiptideClient,
			onBackToApp: () => ConnectProviderMessage.ClickedBackToApp(),
		})
	},
})
