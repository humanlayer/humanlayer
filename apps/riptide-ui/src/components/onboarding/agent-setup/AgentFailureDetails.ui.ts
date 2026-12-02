import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { WiredProviderSignInCard } from '@/components/provider-sign-in/WiredProviderSignInCard.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { IN_APP_SIGN_IN_FLAGS } from '@/hooks/useInAppSignIn'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { Command } from '../Command.ui'
import { getProbeFailureSummary } from '../probe-repair'
import { type AgentFailure, getRepairCommand } from './agent-status'

// `useInAppSignInProvider(agent)` as a Stream: the agent while its in-app sign-in experiment is on, else null (schema: `Schema.NullOr(Schema.Literals(['claude', 'codex']))`).
export const inAppSignInProviderStream = (agent: CodingAgent): Stream.Stream<ProviderSignInProvider | null> =>
	zustandStream(useSettingsStore, (state) => state[IN_APP_SIGN_IN_FLAGS[agent]]).pipe(
		Stream.map((enabled) => (enabled ? agent : null)),
	)

export const AgentExecutablePathFormProps = Schema.Struct({
	agent: Schema.Literals(['claude', 'codex']),
})

const AgentExecutablePathFormMessage = UiSchema.TaggedEnum({
	UpdatedPath: { value: Schema.String },
	SubmittedPath: {},
})

export const AgentExecutablePathFormEvents = UiSchema.TaggedEnum({
	Submitted: { path: Schema.NullOr(Schema.String) },
})

// The "executable path" form of a CLI that was not found: the typed path is its own state (`preferredPath`).
export const AgentExecutablePathForm = Html.component({
	name: 'AgentExecutablePathForm',
	props: AgentExecutablePathFormProps,
	model: Schema.Struct({ preferredPath: Schema.String }),
	message: AgentExecutablePathFormMessage,
	events: AgentExecutablePathFormEvents,
	restore: false,
}).make({
	init: () => ({ preferredPath: '' }),
	update: {
		UpdatedPath: ($, { value }) => $.evolve({ preferredPath: value }),
		SubmittedPath: ($) =>
			$.emit(AgentExecutablePathFormEvents.Submitted({ path: $.model.preferredPath.trim() || null })),
	},
	view: (h, model) => {
		const { agent } = h.props
		return h.form
			.class('flex gap-2')
			.on('submit', AgentExecutablePathFormMessage.SubmittedPath(), { preventDefault: true })
			.children(
				h.input
					.attr('aria-label', `${agent === 'claude' ? 'Claude' : 'HumanLayer CLI'} executable path`)
					.class(
						'min-w-0 flex-1 border-b bg-transparent px-1 py-2 font-mono text-xs outline-none focus:border-primary',
					)
					.attr(
						'placeholder',
						agent === 'claude' ? '/absolute/path/to/claude' : '/absolute/path/to/humanlayer',
					)
					.value(model.preferredPath)
					.on('input', ({ value }) => AgentExecutablePathFormMessage.UpdatedPath({ value })),
				Button(h, { type: 'submit', variant: 'secondary', size: 'sm' }).children('Check path'),
			)
	},
})

const AgentAuthSignIn = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly localHostId: string | null
		readonly agent: ProviderSignInProvider
		readonly repairCommand: string
		readonly onSignedIn: () => Msg
	},
) =>
	WiredProviderSignInCard(h, {
		props: { hostId: input.localHostId, provider: input.agent, variant: 'inline', hasChildren: true },
		onEmit: { SignedIn: input.onSignedIn },
		slots: {
			children: h.details
				.class('text-xs')
				.children(
					h.summary.class('cursor-pointer hover:text-foreground').children('Use the terminal instead'),
					h.div.class('mt-2').children(Command(h, { props: { command: input.repairCommand } })),
				),
		},
	})

/**
 * What the agent panel says about a failed probe, as the list of siblings the React fragment was. Call:
 * `parent.children(AgentFailureDetails(h, { agent, failure, localHostId, installationSource, inAppSignInProvider, onCheck }))`.
 * `inAppSignInProvider` is `useInAppSignInProvider(agent)`: read it with `inAppSignInProviderStream(agent)` in the caller.
 * `onCheck(path)` is called for a signed-in provider (`null`) and for a submitted executable path.
 */
export const AgentFailureDetails = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly agent: CodingAgent
		readonly failure: AgentFailure
		readonly localHostId: string | null
		readonly installationSource: string | null | undefined
		readonly inAppSignInProvider: ProviderSignInProvider | null
		readonly onCheck: (path: string | null) => Msg
	},
) => {
	const { agent, failure, localHostId, installationSource, inAppSignInProvider, onCheck } = input
	const repairCommand = getRepairCommand(agent, failure.reason, installationSource)
	const showInAppSignIn = failure.reason === 'authentication_required' && inAppSignInProvider !== null
	const hasActionableRepair =
		agent === 'codex' ||
		failure.reason === 'not_found' ||
		failure.reason === 'authentication_required' ||
		failure.reason === 'unsupported_version'
	return [
		h.p.children(getProbeFailureSummary(agent, failure.reason)),
		failure.details
			? h.details
					.class('w-full text-left')
					.children(
						h.summary
							.class('cursor-pointer font-mono text-xs text-muted-foreground hover:text-foreground')
							.children('Show diagnostic output'),
						h.pre
							.class(
								'mt-2 max-h-64 overflow-auto break-words bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap',
							)
							.children(failure.details),
					)
			: null,
		showInAppSignIn
			? AgentAuthSignIn(h, {
					localHostId,
					agent: inAppSignInProvider,
					repairCommand,
					onSignedIn: () => onCheck(null),
				})
			: null,
		hasActionableRepair && !showInAppSignIn ? Command(h, { props: { command: repairCommand } }) : null,
		hasActionableRepair && !showInAppSignIn && failure.reason === 'not_found'
			? AgentExecutablePathForm(h, {
					props: { agent },
					onEmit: { Submitted: ({ path }) => onCheck(path) },
				})
			: null,
	]
}
