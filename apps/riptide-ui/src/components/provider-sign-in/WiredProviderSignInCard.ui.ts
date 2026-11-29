import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProviderLoginStatus } from '@humanlayer/db/tables/provider-login-requests'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { cancelProviderLogin, startProviderLogin, submitProviderLoginCode } from '@/hooks/useProviderLogin.ui'
import { didSignIn, providerSignInStream } from '@/hooks/useProviderSignIn.ui'
import { openExternalUrl } from '@/integrations/desktop/external-url'

import { ProviderSignInCard, ProviderSignInHostSchema, ProviderSignInRequestSchema } from './ProviderSignInCard.ui'

const ProviderSignInProvider = Schema.Literals(['claude', 'codex'])

export const WiredProviderSignInCardProps = Schema.Struct({
	hostId: Schema.NullOr(Schema.String),
	provider: ProviderSignInProvider,
	variant: Schema.Literals(['card', 'inline']),
	// The `children` slot is drawn under the actions, for a terminal fallback; pass true when the slot has content.
	hasChildren: Schema.optional(Schema.Boolean),
})

// `onSignedIn`: fires once when a sign-in started while this card was mounted succeeds.
export const WiredProviderSignInCardEvents = UiSchema.TaggedEnum({
	SignedIn: {},
})

const WiredProviderSignInCardMessage = UiSchema.TaggedEnum({
	ChangedProviderSignIn: { host: ProviderSignInHostSchema, request: Schema.NullOr(ProviderSignInRequestSchema) },
	CompletedStartSignIn: {},
	RequestedSignInCard: {},
	RequestedCancelCard: { requestId: Schema.String },
	RequestedSubmitCodeCard: { requestId: Schema.String, code: Schema.String },
	RequestedOpenUrlCard: { url: Schema.String },
	RequestedOpenDaemonSettingsCard: {},
})
const Msg = WiredProviderSignInCardMessage

const StartSignIn = Command.make(
	'app/provider-sign-in/StartSignIn',
	{ args: { hostId: Schema.NullOr(Schema.String), provider: ProviderSignInProvider } },
	({ hostId, provider }) => startProviderLogin({ hostId, provider }).pipe(Effect.as(Msg.CompletedStartSignIn())),
)

const CancelSignIn = Command.make(
	'app/provider-sign-in/CancelSignIn',
	{ args: { requestId: Schema.String } },
	({ requestId }) => cancelProviderLogin(requestId).pipe(Effect.as(Component.noop)),
)

const SubmitSignInCode = Command.make(
	'app/provider-sign-in/SubmitSignInCode',
	{ args: { requestId: Schema.String, code: Schema.String } },
	({ requestId, code }) => submitProviderLoginCode(requestId, code).pipe(Effect.as(Component.noop)),
)

// `void openExternalUrl(url)`: a rejected open is not reported.
const OpenSignInUrl = Command.make('app/provider-sign-in/OpenSignInUrl', { args: { url: Schema.String } }, ({ url }) =>
	Effect.tryPromise(() => openExternalUrl(url)).pipe(
		Effect.catchCause(() => Effect.void),
		Effect.as(Component.noop),
	),
)

const OpenDaemonSettings = Command.make('app/provider-sign-in/OpenDaemonSettings', {}, () =>
	navigate({ to: '/settings/daemons' }).pipe(Effect.as(Component.noop)),
)

// Draw it as `WiredProviderSignInCard(h, { props: { hostId, provider, variant, hasChildren? }, onEmit: { SignedIn: () => msg },
// slots: { children } })`; pass `hasChildren: true` with the slot.
export const WiredProviderSignInCard = Html.component({
	name: 'WiredProviderSignInCard',
	props: WiredProviderSignInCardProps,
	model: Schema.Struct({
		// Start from `offline` and no request, as the hook's first read.
		host: ProviderSignInHostSchema,
		request: Schema.NullOr(ProviderSignInRequestSchema),
		isStarting: Schema.Boolean,
		// `request?.status` of the previous read: `null` at mount, so a request already `succeeded` does not fire.
		previousStatus: Schema.NullOr(opaque<ProviderLoginStatus>()),
	}),
	message: WiredProviderSignInCardMessage,
	events: WiredProviderSignInCardEvents,
	slots: ['children'],
}).make({
	init: () => ({ host: { state: 'offline' }, request: null, isStarting: false, previousStatus: null }),
	update: {
		ChangedProviderSignIn: ($, { host, request }) => {
			const status = request?.status ?? null
			const next = $.evolve({ host, request, previousStatus: status })
			return didSignIn($.model.previousStatus, status)
				? next.emit(WiredProviderSignInCardEvents.SignedIn())
				: next
		},
		CompletedStartSignIn: ($) => $.evolve({ isStarting: false }),
		RequestedSignInCard: ($) =>
			$.props.hostId === null
				? $.model
				: $.evolve({ isStarting: true }).run(
						StartSignIn.make({ hostId: $.props.hostId, provider: $.props.provider }),
					),
		RequestedCancelCard: ($, { requestId }) => $.run(CancelSignIn.make({ requestId })),
		RequestedSubmitCodeCard: ($, { requestId, code }) => $.run(SubmitSignInCode.make({ requestId, code })),
		RequestedOpenUrlCard: ($, { url }) => $.run(OpenSignInUrl.make({ url })),
		RequestedOpenDaemonSettingsCard: ($) => $.run(OpenDaemonSettings.make()),
	},
	subscriptions: ({ props }) => [
		Subscription.make('provider-sign-in', [props.hostId, props.provider], ([hostId, provider]) =>
			providerSignInStream(hostId, provider).pipe(
				Stream.map(({ host, request }) => Msg.ChangedProviderSignIn({ host, request })),
			),
		),
	],
	view: (h, model) =>
		ProviderSignInCard(h, {
			props: {
				provider: h.props.provider,
				request: model.request,
				variant: h.props.variant,
				host: model.host,
				isStarting: model.isStarting,
				hasChildren: h.props.hasChildren,
			},
			onEmit: {
				RequestedSignIn: () => Msg.RequestedSignInCard(),
				RequestedCancel: ({ requestId }) => Msg.RequestedCancelCard({ requestId }),
				RequestedSubmitCode: ({ requestId, code }) => Msg.RequestedSubmitCodeCard({ requestId, code }),
				RequestedOpenUrl: ({ url }) => Msg.RequestedOpenUrlCard({ url }),
				RequestedOpenDaemonSettings: () => Msg.RequestedOpenDaemonSettingsCard(),
			},
			slots: { children: h.slots.children },
		}),
})
