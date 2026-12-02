import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'
import { RefreshCw } from 'lucide'

import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { IN_APP_SIGN_IN_FLAGS } from '@/hooks/useInAppSignIn'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { AGENT_LABELS, agentPanelStatus } from './agent-status'
import { AgentFailureDetails, inAppSignInProviderStream } from './AgentFailureDetails.ui'
import { AgentReadyDetails } from './AgentReadyDetails.ui'

export const AgentPanelProps = Schema.Struct({
	agent: Schema.Literals(['claude', 'codex']),
	localHostId: Schema.NullOr(Schema.String),
	connection: opaque<AgentConnection | undefined>(),
	isChecking: Schema.Boolean,
	probeError: Schema.NullOr(Schema.String),
	showInstallationAdvice: Schema.Boolean,
})

const AgentPanelMessage = UiSchema.TaggedEnum({
	ChangedInAppSignInProvider: { provider: Schema.NullOr(Schema.Literals(['claude', 'codex'])) },
	SubmittedCheckPath: { path: Schema.NullOr(Schema.String) },
	ClickedCheck: {},
	ClickedDismissInstallationAdvice: {},
})

// `onCheck(path)` and `onDismissInstallationAdvice()` of the React props.
export const AgentPanelEvents = UiSchema.TaggedEnum({
	RequestedCheck: { path: Schema.NullOr(Schema.String) },
	RequestedDismissInstallationAdvice: {},
})

// `useInAppSignInProvider(agent)`, read once at the start so the first frame is what React drew.
const readInAppSignInProvider = (agent: CodingAgent): ProviderSignInProvider | null =>
	useSettingsStore.getState()[IN_APP_SIGN_IN_FLAGS[agent]] ? agent : null

const AgentPanelAction = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly isReady: boolean
		readonly isFailed: boolean
		readonly isChecking: boolean
		readonly onClick: Msg
	},
) => {
	const configured = input.isReady || input.isFailed
	const content = () => {
		if (configured) {
			return [
				Icon(h, 'RefreshCw', RefreshCw, { class: cn('size-3.5', input.isChecking && 'animate-spin') }),
				' Check again',
			]
		}
		return input.isChecking ? 'Checking…' : `Configure ${input.label}`
	}
	return Button(h, { class: 'mt-2', type: 'button', variant: configured ? 'secondary' : 'default', size: 'sm' })
		.on('click', input.onClick)
		.disabled(input.isChecking)
		.children(content())
}

/**
 * One coding agent's connection card on the onboarding step. Draw it as
 * `AgentPanel(h, { key: agent, props: { agent, localHostId, connection, isChecking, probeError, showInstallationAdvice }, onEmit })`.
 * Two panels in one view need their own `key`.
 */
export const AgentPanel = Html.component({
	name: 'AgentPanel',
	props: AgentPanelProps,
	model: Schema.Struct({ inAppSignInProvider: Schema.NullOr(Schema.Literals(['claude', 'codex'])) }),
	message: AgentPanelMessage,
	events: AgentPanelEvents,
	restore: false,
}).make({
	init: ({ props }) => ({ inAppSignInProvider: readInAppSignInProvider(props.agent) }),
	update: {
		ChangedInAppSignInProvider: ($, { provider }) => $.evolve({ inAppSignInProvider: provider }),
		SubmittedCheckPath: ($, { path }) => $.emit(AgentPanelEvents.RequestedCheck({ path })),
		ClickedCheck: ($) => $.emit(AgentPanelEvents.RequestedCheck({ path: $.props.connection?.path ?? null })),
		ClickedDismissInstallationAdvice: ($) => $.emit(AgentPanelEvents.RequestedDismissInstallationAdvice()),
	},
	subscriptions: ({ props }) => [
		Subscription.make('in-app-sign-in', [props.agent], ([agent]) =>
			inAppSignInProviderStream(agent).pipe(
				Stream.map((provider) => AgentPanelMessage.ChangedInAppSignInProvider({ provider })),
			),
		),
	],
	view: (h, model) => {
		const { agent, localHostId, connection, isChecking, probeError, showInstallationAdvice } = h.props
		const label = AGENT_LABELS[agent]
		const { isReady, failure, panelClass, statusClass, statusLabel } = agentPanelStatus(connection, isChecking)

		const body = () => {
			if (isReady && connection?.status === 'ready') {
				return AgentReadyDetails(h, {
					agent,
					connection,
					probeError,
					showInstallationAdvice,
					onDismissInstallationAdvice: () => AgentPanelMessage.ClickedDismissInstallationAdvice(),
				})
			}
			if (isChecking) {
				return [h.p.children(`Checking the version and asking ${label} for a short response...`)]
			}
			if (failure) {
				return AgentFailureDetails(h, {
					agent,
					failure,
					localHostId,
					installationSource: connection?.installationSource ?? null,
					inAppSignInProvider: model.inAppSignInProvider,
					onCheck: (path) => AgentPanelMessage.SubmittedCheckPath({ path }),
				})
			}
			if (probeError) {
				return [h.p.class('text-destructive').children(`Could not run the device check: ${probeError}`)]
			}
			return [h.p.class('text-xs').children(`Add ${label} so you can use it for sessions.`)]
		}

		return h.div
			.class(
				// min-w-0 lets this grid item shrink to the track: without it the nowrap executable path sets the card's min-content width.
				cn('min-w-0 rounded-md border p-3', panelClass),
			)
			.children(
				h.div
					.class('flex items-center justify-between')
					.children(
						h.span.class('text-sm font-medium').children(label),
						h.span.class(cn('text-[10px] uppercase tracking-wider', statusClass)).children(statusLabel),
					),
				h.div.class('mt-2 space-y-2 text-sm text-muted-foreground').children(body()),
				AgentPanelAction(h, {
					label,
					isReady,
					isFailed: failure !== null,
					isChecking,
					onClick: AgentPanelMessage.ClickedCheck(),
				}),
			)
	},
})
