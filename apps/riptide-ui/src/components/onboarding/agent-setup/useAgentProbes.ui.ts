import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { readQueryClient, mutate } from '@/effect-ui/query.ui'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { type CodingAgent, probeCodingAgent } from '@/integrations/desktop/diagnostics'

const CodingAgentSchema = Schema.Literals(['claude', 'codex'])

export const AgentProbesMessage = UiSchema.TaggedEnum({
	StartedProbes: {},
	ChangedConnections: { connections: opaque<readonly AgentConnection[]>() },
	ChangedChecking: { agent: CodingAgentSchema, checking: Schema.Boolean },
	RequestedCheck: { agent: CodingAgentSchema, path: Schema.NullOr(Schema.String) },
	SucceededProbeAgent: { agent: CodingAgentSchema, ready: Schema.Boolean },
	FailedProbeAgent: { agent: CodingAgentSchema, error: opaque<Error>() },
})

// The hook's `onAgentReady`: a probe that found a ready agent.
export const AgentProbesEvents = UiSchema.TaggedEnum({ FoundReadyAgent: {} })

const PerAgent = <S extends Schema.Top>(schema: S) => Schema.Struct({ claude: schema, codex: schema })

const AgentProbesModel = Schema.Struct({
	connections: opaque<readonly AgentConnection[]>(),
	// The mutation observers' `isPending`: it guards `checkAgent` against a second probe of one agent from this owner.
	pending: PerAgent(Schema.Boolean),
	// `useIsMutating` over the probe mutation keys: any probe in flight in the app, not only this owner's.
	checking: PerAgent(Schema.Boolean),
	// The mutation observers' `error`: the last failed probe, cleared when the next one starts.
	error: PerAgent(opaque<Error | null>()),
})

type PerAgentValue<T> = { readonly claude: T; readonly codex: T }

const withAgent = <T>(record: PerAgentValue<T>, agent: CodingAgent, value: T): PerAgentValue<T> =>
	agent === 'claude' ? { ...record, claude: value } : { ...record, codex: value }

const probeMutationKey = (agent: CodingAgent) => ['coding-agent-probe', agent] as const

// `useMutation({ mutationKey, mutationFn, onSuccess: recordProbeResult })` and its `mutate`, as one Command.
const ProbeAgent = Command.make(
	'app/onboarding/ProbeAgent',
	{ args: { agent: CodingAgentSchema, path: Schema.NullOr(Schema.String) } },
	({ agent, path }) =>
		mutate(
			{
				mutationKey: probeMutationKey(agent),
				mutationFn: (preferredPath: string | null) => probeCodingAgent({ agent, preferredPath }),
				networkMode: 'always',
				retry: false,
				onSuccess: useAgentConnectionsStore.getState().recordProbeResult,
			},
			path,
		).pipe(
			Effect.match({
				onSuccess: (result) =>
					AgentProbesMessage.SucceededProbeAgent({ agent, ready: result.status === 'ready' }),
				onFailure: (error) => AgentProbesMessage.FailedProbeAgent({ agent, error }),
			}),
		),
)

// `useIsMutating({ mutationKey }) > 0`.
const checkingStream = (agent: CodingAgent) =>
	Stream.suspend(() => {
		const queryClient = readQueryClient()
		return storeStream({
			subscribe: (changed) => queryClient.getMutationCache().subscribe(() => changed()),
			read: () => queryClient.isMutating({ mutationKey: probeMutationKey(agent) }) > 0,
		})
	}).pipe(Stream.map((checking) => AgentProbesMessage.ChangedChecking({ agent, checking })))

// The port of `useAgentProbes`. A headless owner:
//   AgentProbes(h, {
//     props: {},
//     onEmit: { FoundReadyAgent: () => ... },
//     view: (agentProbes) => ...,
//   })
// The closure reads `agentProbes.connections`, `.claudeProbe.error`, `.codexProbe.error`, `.isClaudeChecking` and
// `.isCodexChecking`. `checkAgent(agent, path)` is the part `agentProbes.check(h.button, agent, path)`: the click of that
// button checks the agent. Like the hook, the owner probes every agent that is `not_checked` once when it starts.
export const AgentProbes = Html.component({
	name: 'UiAgentProbes',
	props: Schema.Struct({}),
	model: AgentProbesModel,
	message: AgentProbesMessage,
	events: AgentProbesEvents,
	// A component drawn in the closure (a panel's event is no part click) checks an agent with
	// `$.send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent, path }))`.
	shares: { value: () => ({}), receives: ['RequestedCheck'] },
}).make({
	init: () => ({
		connections: useAgentConnectionsStore.getState().agentConnections,
		pending: { claude: false, codex: false },
		checking: { claude: false, codex: false },
		error: { claude: null, codex: null },
	}),
	update: {
		StartedProbes: ($) => {
			const agents = $.model.connections.flatMap((entry) => (entry.status === 'not_checked' ? [entry.agent] : []))
			return $.evolve({
				pending: (pending) =>
					agents.reduce<PerAgentValue<boolean>>((next, agent) => withAgent(next, agent, true), pending),
				error: (error) =>
					agents.reduce<PerAgentValue<Error | null>>((next, agent) => withAgent(next, agent, null), error),
			}).run(...agents.map((agent) => ProbeAgent.make({ agent, path: null })))
		},
		ChangedConnections: ($, { connections }) => $.evolve({ connections }),
		ChangedChecking: ($, { agent, checking }) =>
			$.evolve({ checking: (current) => withAgent(current, agent, checking) }),
		RequestedCheck: ($, { agent, path }) =>
			$.model.pending[agent]
				? $.model
				: $.evolve({
						pending: (pending) => withAgent(pending, agent, true),
						error: (error) => withAgent(error, agent, null),
					}).run(ProbeAgent.make({ agent, path })),
		SucceededProbeAgent: ($, { agent, ready }) => {
			const settled = $.evolve({ pending: (pending) => withAgent(pending, agent, false) })
			return ready ? settled.emit(AgentProbesEvents.FoundReadyAgent()) : settled
		},
		FailedProbeAgent: ($, { agent, error }) =>
			$.evolve({
				pending: (pending) => withAgent(pending, agent, false),
				error: (current) => withAgent(current, agent, error),
			}),
	},
	subscriptions: () => [
		// The hook's mount-only effect.
		Subscription.make('AgentProbes.startup', Stream.make(AgentProbesMessage.StartedProbes())),
		Subscription.make(
			'AgentProbes.connections',
			zustandStream(useAgentConnectionsStore, (state) => state.agentConnections).pipe(
				Stream.map((connections) => AgentProbesMessage.ChangedConnections({ connections })),
			),
		),
		Subscription.make('AgentProbes.checking-claude', checkingStream('claude')),
		Subscription.make('AgentProbes.checking-codex', checkingStream('codex')),
	],
	parts: (p, model) => ({
		connections: model.connections,
		claudeProbe: { error: model.error.claude },
		codexProbe: { error: model.error.codex },
		isClaudeChecking: model.checking.claude,
		isCodexChecking: model.checking.codex,
		check: p.part('button', (b, agent: CodingAgent, path: string | null) =>
			b.on('click', AgentProbesMessage.RequestedCheck({ agent, path })),
		),
	}),
})
