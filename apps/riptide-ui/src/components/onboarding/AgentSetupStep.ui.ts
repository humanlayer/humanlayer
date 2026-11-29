import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Check, ChevronRight, Circle } from 'lucide'

import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { connectStatusLabel } from './agent-setup/agent-status'
import { AgentPanel } from './agent-setup/AgentPanel.ui'
import { AgentProbes, AgentProbesMessage } from './agent-setup/useAgentProbes.ui'

const AgentSetupStepBodyProps = Schema.Struct({
	open: Schema.Boolean,
	connections: opaque<readonly AgentConnection[]>(),
	claudeProbeError: Schema.NullOr(Schema.String),
	codexProbeError: Schema.NullOr(Schema.String),
	isClaudeChecking: Schema.Boolean,
	isCodexChecking: Schema.Boolean,
})

const AgentSetupStepBodyEvents = UiSchema.TaggedEnum({ RequestedToggle: {} })

const AgentSetupStepBodyMessage = UiSchema.TaggedEnum({
	ChangedDismissedInstallationAdvice: { dismissed: opaque<Partial<Record<CodingAgent, string>>>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ToggledCollapsible: {},
	RequestedCheckClaudePanel: { path: Schema.NullOr(Schema.String) },
	RequestedCheckCodexPanel: { path: Schema.NullOr(Schema.String) },
	RequestedDismissClaudeInstallationAdvice: {},
})

const DismissInstallationAdvice = Command.make(
	'app/onboarding/DismissClaudeInstallationAdvice',
	{ args: { source: Schema.String } },
	({ source }) =>
		Effect.sync(() => useAgentConnectionsStore.getState().dismissInstallationAdvice('claude', source)).pipe(
			Effect.as(Component.noop),
		),
)

// The step's body. It sits in the closure of `AgentProbes`, so it can ask that owner for a check: a panel's event is no click of a part.
const AgentSetupStepBody = Html.component({
	name: 'AgentSetupStepBody',
	props: AgentSetupStepBodyProps,
	model: Schema.Struct({
		dismissed: opaque<Partial<Record<CodingAgent, string>>>(),
		localHostId: Schema.NullOr(Schema.String),
	}),
	message: AgentSetupStepBodyMessage,
	events: AgentSetupStepBodyEvents,
	restore: false,
}).make({
	init: () => ({
		dismissed: useAgentConnectionsStore.getState().dismissedInstallationAdvice,
		localHostId: readLocalHostIdState().localHostId,
	}),
	update: {
		ChangedDismissedInstallationAdvice: ($, { dismissed }) => $.evolve({ dismissed }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ToggledCollapsible: ($) => $.emit(AgentSetupStepBodyEvents.RequestedToggle()),
		RequestedCheckClaudePanel: ($, { path }) =>
			$.send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent: 'claude', path })),
		RequestedCheckCodexPanel: ($, { path }) =>
			$.send(AgentProbes, AgentProbesMessage.RequestedCheck({ agent: 'codex', path })),
		RequestedDismissClaudeInstallationAdvice: ($) => {
			const claudeConnection = $.props.connections.find((connection) => connection.agent === 'claude')
			return claudeConnection?.status === 'ready'
				? $.run(DismissInstallationAdvice.make({ source: claudeConnection.installationSource }))
				: $.model
		},
	},
	subscriptions: () => [
		Subscription.make(
			'dismissed-installation-advice',
			zustandStream(useAgentConnectionsStore, (state) => state.dismissedInstallationAdvice).pipe(
				Stream.map((dismissed) => AgentSetupStepBodyMessage.ChangedDismissedInstallationAdvice({ dismissed })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => AgentSetupStepBodyMessage.ChangedLocalHostId({ localHostId })),
			),
		),
	],
	view: (h, model) => {
		const { open, connections, claudeProbeError, codexProbeError, isClaudeChecking, isCodexChecking } = h.props
		const claudeConnection = connections.find((connection) => connection.agent === 'claude')
		const codexConnection = connections.find((connection) => connection.agent === 'codex')
		const readyCount = connections.filter((connection) => connection.status === 'ready').length
		const anyAgentReady = connections.some((connection) => connection.status === 'ready')

		const showClaudeInstallationAdvice =
			claudeConnection?.status === 'ready' &&
			claudeConnection.installationSource !== 'native' &&
			claudeConnection.installationSource !== 'standalone' &&
			model.dismissed.claude !== claudeConnection.installationSource

		return Collapsible(h, {
			props: { open },
			onEmit: { Toggled: () => AgentSetupStepBodyMessage.ToggledCollapsible() },
			view: (collapsible) =>
				CollapsibleRoot(collapsible, h.div).children(
					CollapsibleTrigger(
						collapsible,
						h.button.attr('type', 'button').class('flex w-full items-center gap-3 py-4 text-left'),
					).children(
						anyAgentReady
							? Icon(h, 'Check', Check, { class: 'size-4 text-[var(--terminal-success)]' })
							: Icon(h, 'Circle', Circle, { class: 'size-4 text-muted-foreground' }),
						h.span
							.class(
								cn('flex-1 text-sm font-medium', anyAgentReady && 'line-through text-muted-foreground'),
							)
							.children('Connect a coding agent'),
						h.span
							.class('text-xs text-muted-foreground')
							.children(
								connectStatusLabel(isClaudeChecking || isCodexChecking, anyAgentReady, readyCount),
							),
						Icon(h, 'ChevronRight', ChevronRight, {
							class: cn('size-4 transition-transform', open && 'rotate-90'),
						}),
					),
					CollapsibleContent(
						collapsible,
						h.div.class('mb-4 space-y-4 bg-accent/5 px-5 py-4 text-sm'),
					)?.children(
						open
							? [
									h.p
										.class('text-xs uppercase tracking-wider text-muted-foreground')
										.children(
											anyAgentReady
												? 'Coding agent connection · complete'
												: 'Coding agent connection · 0 of 1 connected',
										),
									h.div.class('grid gap-3').children(
										AgentPanel(h, {
											key: 'claude',
											props: {
												agent: 'claude',
												localHostId: model.localHostId,
												connection: claudeConnection,
												isChecking: isClaudeChecking,
												probeError: claudeProbeError,
												showInstallationAdvice: showClaudeInstallationAdvice,
											},
											onEmit: {
												RequestedCheck: ({ path }) =>
													AgentSetupStepBodyMessage.RequestedCheckClaudePanel({ path }),
												RequestedDismissInstallationAdvice: () =>
													AgentSetupStepBodyMessage.RequestedDismissClaudeInstallationAdvice(),
											},
										}),
										AgentPanel(h, {
											key: 'codex',
											props: {
												agent: 'codex',
												localHostId: model.localHostId,
												connection: codexConnection,
												isChecking: isCodexChecking,
												probeError: codexProbeError,
												showInstallationAdvice: false,
											},
											onEmit: {
												RequestedCheck: ({ path }) =>
													AgentSetupStepBodyMessage.RequestedCheckCodexPanel({ path }),
												RequestedDismissInstallationAdvice: () => undefined,
											},
										}),
									),
									anyAgentReady
										? h.p
												.class('border-t pt-3 text-xs text-muted-foreground')
												.children(
													h.span
														.class('font-medium text-foreground')
														.children('Connection requirement complete.'),
													' ',
													readyCount < 2
														? 'Adding the other agent does not hold up your first task.'
														: 'Both agents are ready.',
												)
										: null,
								]
							: undefined,
					),
				),
		})
	},
})

export const AgentSetupStepProps = Schema.Struct({ open: Schema.Boolean })

// `onToggle()` and `onAgentReady()` of the React props.
export const AgentSetupStepEvents = UiSchema.TaggedEnum({ RequestedToggle: {}, FoundReadyAgent: {} })

const AgentSetupStepMessage = UiSchema.TaggedEnum({
	ToggledSetupStep: {},
	FoundReadyAgentProbes: {},
})

/**
 * The "Connect a coding agent" step of the onboarding checklist. It probes every agent that was not checked once it starts,
 * as `useAgentProbes` did. Draw it as `AgentSetupStep(h, { props: { open }, onEmit: { RequestedToggle, FoundReadyAgent } })`.
 */
export const AgentSetupStep = Html.component({
	name: 'AgentSetupStep',
	props: AgentSetupStepProps,
	model: Schema.Struct({}),
	message: AgentSetupStepMessage,
	events: AgentSetupStepEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ToggledSetupStep: ($) => $.emit(AgentSetupStepEvents.RequestedToggle()),
		FoundReadyAgentProbes: ($) => $.emit(AgentSetupStepEvents.FoundReadyAgent()),
	},
	view: (h) =>
		AgentProbes(h, {
			props: {},
			onEmit: { FoundReadyAgent: () => AgentSetupStepMessage.FoundReadyAgentProbes() },
			view: (agentProbes) =>
				AgentSetupStepBody(h, {
					props: {
						open: h.props.open,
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
					onEmit: { RequestedToggle: () => AgentSetupStepMessage.ToggledSetupStep() },
				}),
		}),
})
