import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { formatDistanceToNowStrict } from 'date-fns'
import { Schema, Stream } from 'effect'

import { AgentProbes, AgentProbesMessage } from '@/components/onboarding/agent-setup/useAgentProbes.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'
import { isDesktop } from '@/lib/utils'

import { CheckButton } from './CheckButton.ui'
import { lastCheckedAt } from './sign-in-status'
import { SignInHost, SignInHostHeader } from './SignInHost.ui'
import { WiredLocalAgentRow } from './WiredLocalAgentRow.ui'

const AGENTS: readonly CodingAgent[] = ['claude', 'codex']

// `useLocalHost(localHostId)`: the first row of this computer's host, if the org syncs it.
const localHostStream = (localHostId: string | null) =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (localHostId === null) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.host_id, localHostId))
			.select(({ hosts }) => ({ hostName: hosts.host_name, status: hosts.status }))
	}).pipe(Stream.map((read) => read.data?.[0] ?? null))

type LocalHost = NonNullable<Stream.Success<ReturnType<typeof localHostStream>>>

const WiredThisComputerSignInBodyMessage = UiSchema.TaggedEnum({
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedLocalHost: { host: Schema.NullOr(opaque<LocalHost>()) },
	ClickedCheckBoth: {},
	RequestedCheckClaudeRow: { path: Schema.NullOr(Schema.String) },
	RequestedCheckCodexRow: { path: Schema.NullOr(Schema.String) },
})

// The sign-in list's body. It sits in the closure of `AgentProbes`, so it can ask that owner for a check: a row's event is no click of a part.
const WiredThisComputerSignInBody = Html.component({
	name: 'WiredThisComputerSignInBody',
	props: Schema.Struct({
		connections: opaque<readonly AgentConnection[]>(),
		claudeProbeError: Schema.NullOr(Schema.String),
		codexProbeError: Schema.NullOr(Schema.String),
		isClaudeChecking: Schema.Boolean,
		isCodexChecking: Schema.Boolean,
	}),
	model: Schema.Struct({
		localHostId: Schema.NullOr(Schema.String),
		host: Schema.NullOr(opaque<LocalHost>()),
	}),
	message: WiredThisComputerSignInBodyMessage,
	restore: false,
}).make({
	init: () => ({ localHostId: readLocalHostIdState().localHostId, host: null }),
	update: {
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedLocalHost: ($, { host }) => $.evolve({ host }),
		// `checkAgent(agent, connectionFor(agent)?.path ?? null)` for each agent.
		ClickedCheckBoth: ($) => {
			const pathOf = (agent: CodingAgent) =>
				$.props.connections.find((connection) => connection.agent === agent)?.path ?? null
			return $.send(
				AgentProbes,
				AgentProbesMessage.RequestedCheck({ agent: 'claude', path: pathOf('claude') }),
			).send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent: 'codex', path: pathOf('codex') }))
		},
		RequestedCheckClaudeRow: ($, { path }) =>
			$.send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent: 'claude', path })),
		RequestedCheckCodexRow: ($, { path }) =>
			$.send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent: 'codex', path })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => WiredThisComputerSignInBodyMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make('local-host', [model.localHostId], ([localHostId]) =>
			localHostStream(localHostId).pipe(
				Stream.map((host) => WiredThisComputerSignInBodyMessage.ChangedLocalHost({ host })),
			),
		),
	],
	view: (h, model) => {
		if (!isDesktop()) {
			return h.text('')
		}
		const { connections, claudeProbeError, codexProbeError, isClaudeChecking, isCodexChecking } = h.props
		const { localHostId, host } = model
		const checkedAt = lastCheckedAt(connections)
		const connectionFor = (agent: CodingAgent) => connections.find((connection) => connection.agent === agent)
		const probes = {
			claude: { isChecking: isClaudeChecking, error: claudeProbeError },
			codex: { isChecking: isCodexChecking, error: codexProbeError },
		}
		const rowMessage = {
			claude: (path: string | null) => WiredThisComputerSignInBodyMessage.RequestedCheckClaudeRow({ path }),
			codex: (path: string | null) => WiredThisComputerSignInBodyMessage.RequestedCheckCodexRow({ path }),
		}

		return SignInHost(h).children(
			SignInHostHeader(h, {
				name: host?.hostName ?? 'This computer',
				shortId: localHostId?.slice(0, 8) ?? null,
				online: host?.status === 'online',
				isThisComputer: true,
				children: [
					checkedAt !== null
						? h.span.children(`checked ${formatDistanceToNowStrict(checkedAt, { addSuffix: true })}`)
						: null,
					CheckButton(h, {
						isChecking: isClaudeChecking || isCodexChecking,
						onClick: WiredThisComputerSignInBodyMessage.ClickedCheckBoth(),
						children: ['Check both'],
					}),
				],
			}),
			AGENTS.map((agent) =>
				WiredLocalAgentRow(h, {
					key: agent,
					props: {
						agent,
						localHostId,
						connection: connectionFor(agent),
						isChecking: probes[agent].isChecking,
						probeError: probes[agent].error,
					},
					onEmit: { RequestedCheck: ({ path }) => rowMessage[agent](path) },
				}),
			),
		)
	},
})

/**
 * The "This computer" sign-in list of the agent settings: the host header with "Check both", and one row per agent. It
 * probes every agent that was not checked once it starts, as `useAgentProbes` did. Draws nothing outside the desktop app.
 * Draw it as `WiredThisComputerSignIn(h, { props: {} })`.
 */
export const WiredThisComputerSignIn = Html.component({
	name: 'WiredThisComputerSignIn',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AgentProbes(h, {
			props: {},
			onEmit: { FoundReadyAgent: () => undefined },
			view: (agentProbes) =>
				WiredThisComputerSignInBody(h, {
					props: {
						connections: agentProbes.connections,
						claudeProbeError:
							agentProbes.claudeProbe.error instanceof Error
								? agentProbes.claudeProbe.error.message
								: null,
						codexProbeError:
							agentProbes.codexProbe.error instanceof Error ? agentProbes.codexProbe.error.message : null,
						isClaudeChecking: agentProbes.isClaudeChecking,
						isCodexChecking: agentProbes.isCodexChecking,
					},
				}),
		}),
})
