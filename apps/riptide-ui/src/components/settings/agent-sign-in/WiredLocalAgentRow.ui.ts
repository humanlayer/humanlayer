import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { AGENT_LABELS, agentPanelStatus } from '@/components/onboarding/agent-setup/agent-status'
import {
	AgentFailureDetails,
	inAppSignInProviderStream,
} from '@/components/onboarding/agent-setup/AgentFailureDetails.ui'
import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { IN_APP_SIGN_IN_FLAGS } from '@/hooks/useInAppSignIn'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { CheckButton } from './CheckButton.ui'
import { SignInAgentRow, SignInRowActions, SignInRowDetail } from './SignInHost.ui'
import { WiredLocalAgentStatus } from './WiredLocalAgentStatus.ui'
import { WiredProviderSignInCells } from './WiredProviderSignInCells.ui'

const ProviderLiteral = Schema.Literals(['claude', 'codex'])

export const WiredLocalAgentRowProps = Schema.Struct({
	agent: ProviderLiteral,
	localHostId: Schema.NullOr(Schema.String),
	connection: opaque<AgentConnection | undefined>(),
	isChecking: Schema.Boolean,
	probeError: Schema.NullOr(Schema.String),
})

const WiredLocalAgentRowMessage = UiSchema.TaggedEnum({
	ChangedInAppSignInProvider: { provider: Schema.NullOr(ProviderLiteral) },
	ClickedCheck: {},
	SignedInCells: {},
	SubmittedCheckPath: { path: Schema.NullOr(Schema.String) },
})

// `onCheck(path)` of the React props: `path` is the executable path to check, or the agent's own when `null`.
export const WiredLocalAgentRowEvents = UiSchema.TaggedEnum({
	RequestedCheck: { path: Schema.NullOr(Schema.String) },
})

// `useInAppSignInProvider(agent)`, read once at the start so the first frame is what React drew.
const readInAppSignInProvider = (agent: CodingAgent): ProviderSignInProvider | null =>
	useSettingsStore.getState()[IN_APP_SIGN_IN_FLAGS[agent]] ? agent : null

/**
 * One agent's row in the "This computer" sign-in list: its status, the sign-in cells or the check button, and what went
 * wrong when the check failed. Draw it as
 * `WiredLocalAgentRow(h, { key: agent, props: { agent, localHostId, connection, isChecking, probeError }, onEmit: { RequestedCheck: ({ path }) => msg } })`.
 * Two rows in one view need their own `key`.
 */
export const WiredLocalAgentRow = Html.component({
	name: 'WiredLocalAgentRow',
	props: WiredLocalAgentRowProps,
	// What `useInAppSignInProvider(agent)` returned: the agent while its in-app sign-in experiment is on.
	model: Schema.Struct({ inAppSignInProvider: Schema.NullOr(ProviderLiteral) }),
	message: WiredLocalAgentRowMessage,
	events: WiredLocalAgentRowEvents,
	restore: false,
}).make({
	init: ({ props }) => ({ inAppSignInProvider: readInAppSignInProvider(props.agent) }),
	update: {
		ChangedInAppSignInProvider: ($, { provider }) => $.evolve({ inAppSignInProvider: provider }),
		ClickedCheck: ($) =>
			$.emit(WiredLocalAgentRowEvents.RequestedCheck({ path: $.props.connection?.path ?? null })),
		SignedInCells: ($) =>
			$.emit(WiredLocalAgentRowEvents.RequestedCheck({ path: $.props.connection?.path ?? null })),
		SubmittedCheckPath: ($, { path }) => $.emit(WiredLocalAgentRowEvents.RequestedCheck({ path })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('in-app-sign-in', [props.agent], ([agent]) =>
			inAppSignInProviderStream(agent).pipe(
				Stream.map((provider) => WiredLocalAgentRowMessage.ChangedInAppSignInProvider({ provider })),
			),
		),
	],
	view: (h, model) => {
		const { agent, localHostId, connection, isChecking, probeError } = h.props
		const { isReady, failure } = agentPanelStatus(connection, isChecking)
		// `useInAppSignInProvider(isReady ? agent : null)`.
		const signInProvider = isReady ? model.inAppSignInProvider : null

		return SignInAgentRow(h, {
			name: AGENT_LABELS[agent],
			children: [
				WiredLocalAgentStatus(h, { props: { agent, connection, isChecking, probeError } }),
				signInProvider !== null && localHostId
					? WiredProviderSignInCells(h, {
							props: { hostId: localHostId, provider: signInProvider, isColocated: true },
							onEmit: { SignedIn: () => WiredLocalAgentRowMessage.SignedInCells() },
						})
					: SignInRowActions(h).children(
							isReady
								? null
								: CheckButton(h, {
										isChecking,
										primary: failure === null,
										onClick: WiredLocalAgentRowMessage.ClickedCheck(),
										children: [failure ? 'Check again' : 'Check'],
									}),
						),
				failure && !isChecking
					? SignInRowDetail(h).children(
							AgentFailureDetails(h, {
								agent,
								failure,
								localHostId,
								installationSource: connection?.installationSource ?? null,
								inAppSignInProvider: model.inAppSignInProvider,
								onCheck: (path) => WiredLocalAgentRowMessage.SubmittedCheckPath({ path }),
							}),
						)
					: null,
			],
		})
	},
})
