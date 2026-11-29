import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { AGENT_LABELS, agentPanelStatus } from '@/components/onboarding/agent-setup/agent-status'
import { AgentReadyDetails } from '@/components/onboarding/agent-setup/AgentReadyDetails.ui'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { checkStatusTone } from './sign-in-status'
import { SignInRowStatus } from './SignInHost.ui'

const WiredLocalAgentStatusMessage = UiSchema.TaggedEnum({
	ChangedDismissedAdvice: { source: Schema.NullOr(Schema.String) },
	ClickedDismissInstallationAdvice: {},
})

const DismissInstallationAdvice = Command.make(
	'app/settings/DismissInstallationAdvice',
	{ args: { agent: opaque<CodingAgent>(), source: Schema.String } },
	({ agent, source }) =>
		Effect.sync(() => useAgentConnectionsStore.getState().dismissInstallationAdvice(agent, source)).pipe(
			Effect.as(Component.noop),
		),
)

export const WiredLocalAgentStatusProps = Schema.Struct({
	agent: opaque<CodingAgent>(),
	connection: opaque<AgentConnection | undefined>(),
	isChecking: Schema.Boolean,
	probeError: Schema.NullOr(Schema.String),
})

// A local agent's status cell in the sign-in list.
// `WiredLocalAgentStatus(h, { props: { agent, connection, isChecking, probeError } })`.
export const WiredLocalAgentStatus = Html.component({
	name: 'WiredLocalAgentStatus',
	props: WiredLocalAgentStatusProps,
	// What `useAgentConnectionsStore` holds for the Claude install advice.
	model: Schema.Struct({ dismissedClaudeAdvice: Schema.NullOr(Schema.String) }),
	message: WiredLocalAgentStatusMessage,
}).make({
	init: () => ({
		dismissedClaudeAdvice: useAgentConnectionsStore.getState().dismissedInstallationAdvice.claude ?? null,
	}),
	update: {
		ChangedDismissedAdvice: ($, { source }) => $.evolve({ dismissedClaudeAdvice: source }),
		ClickedDismissInstallationAdvice: ($) => {
			const { agent, connection } = $.props
			return connection?.status === 'ready'
				? $.run(DismissInstallationAdvice.make({ agent, source: connection.installationSource }))
				: $.model
		},
	},
	subscriptions: () => [
		Subscription.make(
			'dismissed-advice',
			zustandStream(useAgentConnectionsStore, (state) => state.dismissedInstallationAdvice.claude ?? null).pipe(
				Stream.map((source) => WiredLocalAgentStatusMessage.ChangedDismissedAdvice({ source })),
			),
		),
	],
	view: (h, model) => {
		const { agent, connection, isChecking, probeError } = h.props
		const label = AGENT_LABELS[agent]
		const { isReady, failure, statusLabel } = agentPanelStatus(connection, isChecking)
		const readyConnection = connection?.status === 'ready' ? connection : null
		const showInstallationAdvice =
			agent === 'claude' &&
			readyConnection !== null &&
			readyConnection.installationSource !== 'native' &&
			readyConnection.installationSource !== 'standalone' &&
			model.dismissedClaudeAdvice !== readyConnection.installationSource

		const readyDetails = readyConnection
			? AgentReadyDetails(h, {
					agent,
					connection: readyConnection,
					probeError,
					showInstallationAdvice,
					onDismissInstallationAdvice: () => WiredLocalAgentStatusMessage.ClickedDismissInstallationAdvice(),
				})
			: []

		return SignInRowStatus(h, {
			label: statusLabel,
			tone: checkStatusTone(isReady, failure !== null, isChecking),
			children: [
				...readyDetails,
				isChecking && !readyConnection
					? h.p.children(`Checking the version and asking ${label} for a short response.`)
					: null,
				!connection || connection.status === 'not_checked'
					? h.p.children(`Check ${label} so you can use it for sessions.`)
					: null,
				probeError && !readyConnection
					? h.p.class('text-destructive').children(`Could not run the check: ${probeError}`)
					: null,
			],
		})
	},
})
