import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import type { ProviderSignInHost, ProviderSignInRequest } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { ProviderSignInAction, ProviderSignInMessages } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { ProviderSignInTerminalFallback } from '@/components/provider-sign-in/ProviderSignInTerminalFallback.ui'
import { codingAgentAuthStream } from '@/hooks/use-coding-agent-auth.ui'
import { cancelProviderLogin, startProviderLogin, submitProviderLoginCode } from '@/hooks/useProviderLogin.ui'
import { isSignInActive } from '@/hooks/useProviderSignIn.ui'
import { didSignIn, type ProviderSignInRead, providerSignInStream } from '@/hooks/useProviderSignIn.ui'
import { openExternalUrl } from '@/integrations/desktop/external-url'

import { SignInRowActions, SignInRowDetail } from './SignInHost.ui'

const ProviderLiteral = Schema.Literals(['claude', 'codex'])

export const WiredProviderSignInCellsProps = Schema.Struct({
	hostId: Schema.String,
	provider: ProviderLiteral,
	isColocated: Schema.optional(Schema.Boolean),
})

// The React `onSignedIn`: a sign-in that started while this was mounted has succeeded.
export const WiredProviderSignInCellsEvents = UiSchema.TaggedEnum({ SignedIn: {} })

const WiredProviderSignInCellsMessage = UiSchema.TaggedEnum({
	ChangedSignIn: { read: opaque<ProviderSignInRead>() },
	ChangedAgentAuth: { isSignedIn: Schema.Boolean },
	RequestedSignInAction: {},
	RequestedCancelAction: { requestId: Schema.String },
	RequestedSubmitCodeMessages: { requestId: Schema.String, code: Schema.String },
	RequestedOpenUrlMessages: { url: Schema.String },
	CompletedStartSignIn: {},
})

// `start()`: it flips `isStarting` for as long as it runs, and toasts its own failure.
const StartSignIn = Command.make(
	'app/settings/StartProviderSignIn',
	{ args: { hostId: Schema.String, provider: ProviderLiteral } },
	({ hostId, provider }) =>
		startProviderLogin({ hostId, provider }).pipe(
			Effect.as(WiredProviderSignInCellsMessage.CompletedStartSignIn()),
		),
)

const CancelSignIn = Command.make(
	'app/settings/CancelProviderSignIn',
	{ args: { requestId: Schema.String } },
	({ requestId }) => cancelProviderLogin(requestId).pipe(Effect.as(Component.noop)),
)

const SubmitSignInCode = Command.make(
	'app/settings/SubmitProviderSignInCode',
	{ args: { requestId: Schema.String, code: Schema.String } },
	({ requestId, code }) => submitProviderLoginCode(requestId, code).pipe(Effect.as(Component.noop)),
)

// `void openExternalUrl(url)`.
const OpenSignInUrl = Command.make('app/settings/OpenProviderSignInUrl', { args: { url: Schema.String } }, ({ url }) =>
	Effect.tryPromise(() => openExternalUrl(url)).pipe(
		Effect.catchCause(() => Effect.void),
		Effect.as(Component.noop),
	),
)

// The sign-in cells of one agent row: its action button, and the sign-in flow and terminal fallback under it. Terminal
// fallback stays visible unless the agent already works on the host. It draws a `contents` box around its two cells, which
// React drew as a fragment, so they stay cells of the row's grid.
// `WiredProviderSignInCells(h, { props: { hostId, provider, isColocated? }, onEmit: { SignedIn: () => msg } })`.
export const WiredProviderSignInCells = Html.component({
	name: 'WiredProviderSignInCells',
	props: WiredProviderSignInCellsProps,
	model: Schema.Struct({
		host: opaque<ProviderSignInHost>(),
		request: Schema.NullOr(opaque<ProviderSignInRequest>()),
		hasWorkingSignIn: Schema.Boolean,
		isStarting: Schema.Boolean,
	}),
	message: WiredProviderSignInCellsMessage,
	events: WiredProviderSignInCellsEvents,
}).make({
	init: () => ({
		host: { state: 'offline' },
		request: null,
		hasWorkingSignIn: false,
		isStarting: false,
	}),
	update: {
		ChangedSignIn: ($, { read }) => {
			const signedIn = didSignIn($.model.request?.status ?? null, read.request?.status ?? null)
			const next = $.evolve({ host: read.host, request: read.request })
			return signedIn ? next.emit(WiredProviderSignInCellsEvents.SignedIn()) : next
		},
		ChangedAgentAuth: ($, { isSignedIn }) => $.evolve({ hasWorkingSignIn: isSignedIn }),
		RequestedSignInAction: ($) =>
			$.evolve({ isStarting: true }).run(
				StartSignIn.make({ hostId: $.props.hostId, provider: $.props.provider }),
			),
		RequestedCancelAction: ($, { requestId }) => $.run(CancelSignIn.make({ requestId })),
		RequestedSubmitCodeMessages: ($, { requestId, code }) => $.run(SubmitSignInCode.make({ requestId, code })),
		RequestedOpenUrlMessages: ($, { url }) => $.run(OpenSignInUrl.make({ url })),
		CompletedStartSignIn: ($) => $.evolve({ isStarting: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('sign-in', [props.hostId, props.provider], ([hostId, provider]) =>
			providerSignInStream(hostId, provider).pipe(
				Stream.map((read) => WiredProviderSignInCellsMessage.ChangedSignIn({ read })),
			),
		),
		Subscription.make(
			'agent-auth',
			[props.hostId, props.isColocated === true, props.provider],
			([hostId, isColocated, provider]) =>
				codingAgentAuthStream({ id: hostId, isColocated }, provider).pipe(
					Stream.map(({ isSignedIn }) => WiredProviderSignInCellsMessage.ChangedAgentAuth({ isSignedIn })),
				),
		),
	],
	view: (h, model) => {
		const { provider } = h.props
		const { host, request, hasWorkingSignIn, isStarting } = model
		const showFlow = isSignInActive(request) || request?.error
		return h.div.class('contents').children(
			SignInRowActions(h).children(
				ProviderSignInAction(h, {
					props: { provider, request, host, isStarting, hasWorkingSignIn, size: 'xs' },
					onEmit: {
						RequestedSignIn: () => WiredProviderSignInCellsMessage.RequestedSignInAction(),
						RequestedCancel: ({ requestId }) =>
							WiredProviderSignInCellsMessage.RequestedCancelAction({ requestId }),
					},
				}),
			),
			showFlow || !hasWorkingSignIn
				? SignInRowDetail(h).children(
						showFlow
							? ProviderSignInMessages(h, {
									props: { request, size: 'xs' },
									onEmit: {
										RequestedSubmitCode: ({ requestId, code }) =>
											WiredProviderSignInCellsMessage.RequestedSubmitCodeMessages({
												requestId,
												code,
											}),
										RequestedOpenUrl: ({ url }) =>
											WiredProviderSignInCellsMessage.RequestedOpenUrlMessages({ url }),
									},
								})
							: null,
						ProviderSignInTerminalFallback(h, { provider }),
					)
				: null,
		)
	},
})
