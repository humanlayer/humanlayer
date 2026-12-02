import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { AGENT_LABELS } from '@/components/onboarding/agent-setup/agent-status'
import { providerSignInStatusLabel } from '@/components/provider-sign-in/provider-sign-in-labels'
import type { ProviderSignInRequest } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { codingAgentAuthStream } from '@/hooks/use-coding-agent-auth.ui'
import { providerSignInStream } from '@/hooks/useProviderSignIn.ui'

import { signInStatusTone } from './sign-in-status'
import { SignInAgentRow, SignInRowStatus } from './SignInHost.ui'
import { WiredProviderSignInCells } from './WiredProviderSignInCells.ui'

const ProviderLiteral = Schema.Literals(['claude', 'codex'])

export const WiredHostAgentSignInRowProps = Schema.Struct({
	hostId: Schema.String,
	provider: ProviderLiteral,
})

const WiredHostAgentSignInRowMessage = UiSchema.TaggedEnum({
	ChangedRequest: { request: Schema.NullOr(opaque<ProviderSignInRequest>()) },
	ChangedAgentAuth: { isSignedIn: Schema.Boolean },
})

/**
 * One agent's row on another host in the sign-in list: its sign-in status from HumanLayer, and the sign-in cells.
 * `WiredHostAgentSignInRow(h, { props: { hostId, provider } })`. Draw one per host and provider with its own key.
 */
export const WiredHostAgentSignInRow = Html.component({
	name: 'WiredHostAgentSignInRow',
	props: WiredHostAgentSignInRowProps,
	model: Schema.Struct({
		request: Schema.NullOr(opaque<ProviderSignInRequest>()),
		isSignedIn: Schema.Boolean,
	}),
	message: WiredHostAgentSignInRowMessage,
}).make({
	init: () => ({ request: null, isSignedIn: false }),
	update: {
		ChangedRequest: ($, { request }) => $.evolve({ request }),
		ChangedAgentAuth: ($, { isSignedIn }) => $.evolve({ isSignedIn }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('sign-in', [props.hostId, props.provider], ([hostId, provider]) =>
			providerSignInStream(hostId, provider).pipe(
				Stream.map(({ request }) => WiredHostAgentSignInRowMessage.ChangedRequest({ request })),
			),
		),
		Subscription.make('agent-auth', [props.hostId, props.provider], ([hostId, provider]) =>
			codingAgentAuthStream({ id: hostId, isColocated: false }, provider).pipe(
				Stream.map(({ isSignedIn }) => WiredHostAgentSignInRowMessage.ChangedAgentAuth({ isSignedIn })),
			),
		),
	],
	view: (h, model) => {
		const { hostId, provider } = h.props
		const { request, isSignedIn } = model
		return SignInAgentRow(h, {
			name: AGENT_LABELS[provider],
			children: [
				SignInRowStatus(h, {
					label: providerSignInStatusLabel(request) ?? 'No sign-in from HumanLayer',
					tone: signInStatusTone(request, isSignedIn),
					children: [
						request?.status === 'succeeded' && request.accountLabel
							? h.p.class('text-foreground').children(request.accountLabel)
							: null,
					],
				}),
				WiredProviderSignInCells(h, {
					props: { hostId, provider },
					onEmit: { SignedIn: () => undefined },
				}),
			],
		})
	},
})
