import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { AGENT_OPTIONS, type AgentOption, launcherProviderForAgent } from '@humanlayer/ui/constants/agents'
import { getAgentPermissionModeConstraint, PERMISSION_MODES } from '@humanlayer/ui/constants/permission-modes'
import type { PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'

import { FastModeWarningDialog } from '@/components/FastModeWarningDialog.ui'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { guardCodingAgentSetup } from '@/hooks/use-coding-agent-setup-guard.ui'
import { codingAgentSetupHostStream } from '@/hooks/use-coding-agent-setup-host.ui'
import {
	confirmFastModeToggle,
	decideFastModeToggle,
	fastModeWarningAcknowledgedStream,
} from '@/hooks/useFastModeToggleGuard.ui'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'
import { resolvePermissionsModeForSelectedModel } from '@/lib/model-permissions'
import { createModelRegistry, type ModelRegistry } from '@/lib/model-registry'
import { persistLauncherAgentDefaults } from '@/modules/launcher-v3/persist-agent-defaults'

import {
	type LauncherAgentProviderOption,
	type LauncherAgentSelection,
	LauncherAgentControlWithDialog,
} from './LauncherAgentControl.ui'

export function launcherAgentOptions(
	useFoldCodingAgent: boolean,
	models: ModelRegistry,
): readonly LauncherAgentProviderOption[] {
	const options = useFoldCodingAgent
		? ([
				{ agent: 'claude', provider: 'anthropic', agentLabel: 'Claude Code' },
				{ agent: 'fold', provider: 'codex', agentLabel: 'Codex' },
				{ agent: 'fold', provider: 'xai', agentLabel: 'xAI' },
			] as const)
		: AGENT_OPTIONS.map((agentOption) => ({
				agent: agentOption.value,
				provider: launcherProviderForAgent(agentOption.value),
				agentLabel: agentOption.label,
			}))
	return options.map(({ agent, provider, agentLabel }) => ({
		agent,
		agentLabel,
		provider,
		models: models.optionsFor({ agent, provider }).map((modelOption) => {
			const { effort, defaultEffort } = models.capabilitiesOf({ agent, provider, model: modelOption.value })
			return {
				value: modelOption.value,
				label: modelOption.label,
				effortLevels: effort.supported ? effort.levels : [],
				defaultEffort: defaultEffort ?? null,
			}
		}),
	}))
}

interface Settings {
	readonly defaultClaudeCodeFastMode: boolean
	readonly defaultCodelayerCodexFastMode: boolean
	readonly useFoldCodingAgent: boolean
}

// The settings the control read through `useSettingsStore` selectors.
const settingsOf = (state: ReturnType<typeof useSettingsStore.getState>): Settings => ({
	defaultClaudeCodeFastMode: state.defaultClaudeCodeFastMode,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	useFoldCodingAgent: state.useFoldCodingAgent,
})

const sameSettings = (left: Settings, right: Settings) =>
	left.defaultClaudeCodeFastMode === right.defaultClaudeCodeFastMode &&
	left.defaultCodelayerCodexFastMode === right.defaultCodelayerCodexFastMode &&
	left.useFoldCodingAgent === right.useFoldCodingAgent

// The form's `agent`, `provider`, `model`, `effort`, `fastMode`, `permissionsMode` and `hostId` values come in as props.
// `idPrefix` is the id prefix of the control's triggers: two controls on a page need distinct ones.
export const LauncherAgentControlWiredProps = Schema.Struct({
	agent: opaque<AgentOption>(),
	provider: opaque<ProviderOption>(),
	model: Schema.String,
	effort: Schema.NullOr(Schema.String),
	fastMode: Schema.Boolean,
	permissionsMode: Schema.Literals(PERMISSION_MODES),
	hostId: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	idPrefix: Schema.optional(Schema.String),
})
type Props = typeof LauncherAgentControlWiredProps.Type

// What the control asks of the form, in the order the React wiring called `field.onChange`:
//   ChangedAgent, ChangedProvider, ChangedModel, ChangedEffort, ChangedFastMode, ChangedPermissionsMode  the form sets that field.
//   Blurred                                                                                               the form blurs `agent`.
export const LauncherAgentControlWiredEvents = UiSchema.TaggedEnum({
	ChangedAgent: { agent: opaque<AgentOption>() },
	ChangedProvider: { provider: opaque<ProviderOption>() },
	ChangedModel: { model: Schema.String },
	ChangedEffort: { effort: Schema.NullOr(Schema.String) },
	ChangedFastMode: { enabled: Schema.Boolean },
	ChangedPermissionsMode: { mode: Schema.Literals(PERMISSION_MODES) },
	Blurred: {},
})
type Events = typeof LauncherAgentControlWiredEvents.Type

const LauncherAgentControlWiredMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: opaque<Settings>() },
	ChangedFastModeAcknowledged: { acknowledged: Schema.Boolean },
	ChangedSetupHost: { host: opaque<CodingAgentSetupHost | null>() },
	ChangedModels: { models: opaque<ModelRegistry>() },
	SelectedAgentSettingsControl: { selection: opaque<LauncherAgentSelection>() },
	ChangedFastModeControl: { enabled: Schema.Boolean },
	BlurredControl: {},
	RequestedOpenChangeFastModeWarning: { open: Schema.Boolean },
	ConfirmedFastModeWarning: { dontAskAgain: Schema.Boolean },
	ContinuedAfterSetupGuard: { selection: opaque<LauncherAgentSelection>() },
})
type Message = typeof LauncherAgentControlWiredMessage.Type

const Model = Schema.Struct({
	settings: opaque<Settings>(),
	// `useFastModeToggleGuard`: whether the warning was acknowledged, and whether an enable waits on it.
	fastModeAcknowledged: Schema.Boolean,
	pendingEnableFastMode: Schema.Boolean,
	setupHost: opaque<CodingAgentSetupHost | null>(),
	models: opaque<ModelRegistry>(),
})

// `persistLauncherAgentDefaults(...)`.
const PersistAgentDefaults = Command.make(
	'app/launcherV3/PersistAgentDefaults',
	{
		args: {
			agent: opaque<AgentOption>(),
			provider: opaque<ProviderOption>(),
			model: Schema.String,
			effort: Schema.NullOr(Schema.String),
			fastMode: Schema.Boolean,
		},
	},
	(defaults) => Effect.sync(() => persistLauncherAgentDefaults(defaults)).pipe(Effect.as(Component.noop)),
)

// `useFastModeToggleGuard`'s `confirm`: remember the choice, then persist the enabled fast mode. The form's value
// changes through the `ChangedFastMode` event.
const ConfirmFastModeToggle = Command.make(
	'app/launcherV3/ConfirmFastModeToggle',
	{
		args: {
			dontAskAgain: Schema.Boolean,
			agent: opaque<AgentOption>(),
			provider: opaque<ProviderOption>(),
			model: Schema.String,
			effort: Schema.NullOr(Schema.String),
		},
	},
	({ dontAskAgain, agent, provider, model, effort }) =>
		confirmFastModeToggle(
			dontAskAgain,
			Effect.sync(() => persistLauncherAgentDefaults({ agent, provider, model, effort, fastMode: true })),
		).pipe(Effect.as(Component.noop)),
)

// `guardSetup(...)`: `onContinue` may run at once or after the setup dialog, so the Command stays open until then.
const GuardCodingAgentSetup = Command.make(
	'app/launcherV3/GuardAgentSetup',
	{
		args: {
			agent: Schema.Literals(['codelayer', 'fold']),
			provider: opaque<ProviderOption>(),
			host: Schema.NullOr(opaque<CodingAgentSetupHost>()),
			selection: opaque<LauncherAgentSelection>(),
		},
		stream: true,
	},
	({ agent, provider, host, selection }) =>
		Stream.callback<Message>((queue) =>
			guardCodingAgentSetup({
				agent,
				provider,
				host,
				onContinue: () => {
					Queue.offerUnsafe(queue, LauncherAgentControlWiredMessage.ContinuedAfterSetupGuard({ selection }))
					Queue.endUnsafe(queue)
				},
				onCancel: () => {
					Queue.endUnsafe(queue)
				},
			}),
		),
)

type Context = Component.Update<typeof Model.Type, Message, Events, Props>

const nextPermissionsModeOf = (
	props: Props,
	selection: LauncherAgentSelection,
	autoMode: ReturnType<ModelRegistry['capabilitiesOf']>['autoMode'],
): PermissionsMode => {
	const constraint = getAgentPermissionModeConstraint(selection.agent)
	if (constraint) {
		return constraint.requiredMode
	}
	if (props.agent === 'codelayer' && selection.agent === 'claude' && props.permissionsMode === 'bypass') {
		return autoMode.supported ? 'auto' : 'default'
	}
	return resolvePermissionsModeForSelectedModel({
		model: selection.model,
		currentPermissionsMode: props.permissionsMode,
		autoMode,
	}).nextPermissionsMode
}

// `commitAgentSettings(selection)`: the form changes (as events), then the defaults are persisted.
const commitAgentSettings = ($: Context, selection: LauncherAgentSelection) => {
	const { props, model } = $
	const compatibilityChanged =
		selection.agent !== props.agent || selection.provider !== props.provider || selection.model !== props.model
	const events: Events[] = []
	if (selection.agent !== props.agent) {
		events.push(LauncherAgentControlWiredEvents.ChangedAgent({ agent: selection.agent }))
	}
	if (selection.provider !== props.provider) {
		events.push(LauncherAgentControlWiredEvents.ChangedProvider({ provider: selection.provider }))
	}
	if (selection.model !== props.model) {
		events.push(LauncherAgentControlWiredEvents.ChangedModel({ model: selection.model }))
	}
	if (selection.effort !== props.effort) {
		events.push(LauncherAgentControlWiredEvents.ChangedEffort({ effort: selection.effort }))
	}

	const selectionCapabilities = model.models.capabilitiesOf(selection)
	let resolvedFastMode = props.fastMode
	if (compatibilityChanged) {
		const configuredFastMode =
			selection.agent === 'claude'
				? model.settings.defaultClaudeCodeFastMode
				: model.settings.defaultCodelayerCodexFastMode
		resolvedFastMode = selectionCapabilities.fastMode.supported && configuredFastMode
		if (resolvedFastMode !== props.fastMode) {
			events.push(LauncherAgentControlWiredEvents.ChangedFastMode({ enabled: resolvedFastMode }))
		}
	}

	const nextPermissionsMode = nextPermissionsModeOf(props, selection, selectionCapabilities.autoMode)
	if (nextPermissionsMode !== props.permissionsMode) {
		events.push(LauncherAgentControlWiredEvents.ChangedPermissionsMode({ mode: nextPermissionsMode }))
	}

	const persist = PersistAgentDefaults.make({
		agent: selection.agent,
		provider: selection.provider,
		model: selection.model,
		effort: selection.effort,
		fastMode: resolvedFastMode,
	})
	return events.length === 0
		? $.evolve({}).run(persist)
		: $.evolve({})
				.emit(...events)
				.run(persist)
}

// `commitFastMode(next)`.
const commitFastMode = ($: Context, enabled: boolean) =>
	$.evolve({})
		.emit(LauncherAgentControlWiredEvents.ChangedFastMode({ enabled }))
		.run(
			PersistAgentDefaults.make({
				agent: $.props.agent,
				provider: $.props.provider,
				model: $.props.model,
				effort: $.props.effort,
				fastMode: enabled,
			}),
		)

// `selectAgentSettings(selection)`: a change of agent or provider onto one that needs setup waits for the guard.
const selectAgentSettings = ($: Context, selection: LauncherAgentSelection) => {
	const setupChanged = selection.agent !== $.props.agent || selection.provider !== $.props.provider
	if (!setupChanged || (selection.agent !== 'codelayer' && selection.agent !== 'fold')) {
		return commitAgentSettings($, selection)
	}
	return $.run(
		GuardCodingAgentSetup.make({
			agent: selection.agent,
			provider: selection.provider,
			host: $.model.setupHost,
			selection,
		}),
	)
}

/**
 * `LauncherAgentControlWired(h, { props: { agent, provider, model, effort, fastMode, permissionsMode, hostId, disabled?,
 * idPrefix? }, onEmit: { ChangedAgent, ChangedProvider, ChangedModel, ChangedEffort, ChangedFastMode,
 * ChangedPermissionsMode, Blurred } })`: the agent, model, effort and fast mode controls of the launcher, with the models of
 * the host, the coding agent setup guard and the fast mode warning. See `LauncherAgentControlWiredEvents` for what the
 * form does with each event.
 */
export const LauncherAgentControlWired = Html.component({
	name: 'LauncherAgentControlWired',
	props: LauncherAgentControlWiredProps,
	model: Model,
	message: LauncherAgentControlWiredMessage,
	events: LauncherAgentControlWiredEvents,
	restore: false,
}).make({
	init: () => ({
		settings: settingsOf(useSettingsStore.getState()),
		fastModeAcknowledged: useSettingsStore.getState().fastModeWarningAcknowledged,
		pendingEnableFastMode: false,
		setupHost: null,
		models: createModelRegistry(null),
	}),
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedFastModeAcknowledged: ($, { acknowledged }) => $.evolve({ fastModeAcknowledged: acknowledged }),
		ChangedSetupHost: ($, { host }) => $.evolve({ setupHost: host }),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		SelectedAgentSettingsControl: ($, { selection }) => selectAgentSettings($, selection),
		ChangedFastModeControl: ($, { enabled }) =>
			decideFastModeToggle($.model.fastModeAcknowledged, enabled) === 'warn'
				? $.evolve({ pendingEnableFastMode: true })
				: commitFastMode($, enabled),
		BlurredControl: ($) => $.emit(LauncherAgentControlWiredEvents.Blurred()),
		RequestedOpenChangeFastModeWarning: ($, { open }) => $.evolve({ pendingEnableFastMode: open }),
		ConfirmedFastModeWarning: ($, { dontAskAgain }) =>
			$.evolve({ pendingEnableFastMode: false })
				.emit(LauncherAgentControlWiredEvents.ChangedFastMode({ enabled: true }))
				.run(
					ConfirmFastModeToggle.make({
						dontAskAgain,
						agent: $.props.agent,
						provider: $.props.provider,
						model: $.props.model,
						effort: $.props.effort,
					}),
				),
		ContinuedAfterSetupGuard: ($, { selection }) => commitAgentSettings($, selection),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, settingsOf).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => LauncherAgentControlWiredMessage.ChangedSettings({ settings })),
			),
		),
		Subscription.make(
			'fast-mode-acknowledged',
			fastModeWarningAcknowledgedStream().pipe(
				Stream.map((acknowledged) =>
					LauncherAgentControlWiredMessage.ChangedFastModeAcknowledged({ acknowledged }),
				),
			),
		),
		Subscription.make('setup-host', [props.hostId], ([hostId]) =>
			codingAgentSetupHostStream(hostId).pipe(
				Stream.map((host) => LauncherAgentControlWiredMessage.ChangedSetupHost({ host })),
			),
		),
		Subscription.make('models', [props.hostId], ([hostId]) =>
			hostModelRegistryStream(hostId).pipe(
				Stream.map((models) => LauncherAgentControlWiredMessage.ChangedModels({ models })),
			),
		),
	],
	view: (h, model) => {
		const { agent, provider, effort, fastMode, disabled, idPrefix } = h.props
		const selectedModel = h.props.model
		const fastModeCapability = model.models.capabilitiesOf({ agent, provider, model: selectedModel }).fastMode
		return LauncherAgentControlWithDialog(h, {
			props: {
				agent,
				provider,
				model: selectedModel,
				effort,
				options: launcherAgentOptions(model.settings.useFoldCodingAgent, model.models),
				fastMode,
				fastModeSupported: fastModeCapability.supported,
				disabled,
				idPrefix,
			},
			onEmit: {
				SelectedAgentSettings: (picked) =>
					LauncherAgentControlWiredMessage.SelectedAgentSettingsControl({
						selection: {
							agent: picked.agent,
							provider: picked.provider,
							model: picked.model,
							effort: picked.effort,
						},
					}),
				ChangedFastMode: ({ enabled }) => LauncherAgentControlWiredMessage.ChangedFastModeControl({ enabled }),
				Blurred: () => LauncherAgentControlWiredMessage.BlurredControl(),
			},
			// The warning is drawn last inside the control, where React portalled it out of it.
			slots: {
				dialog: model.pendingEnableFastMode
					? FastModeWarningDialog(h, {
							key: 'fast-mode-warning',
							props: { open: true },
							onEmit: {
								RequestedOpenChange: ({ open }) =>
									LauncherAgentControlWiredMessage.RequestedOpenChangeFastModeWarning({ open }),
								Confirmed: ({ dontAskAgain }) =>
									LauncherAgentControlWiredMessage.ConfirmedFastModeWarning({ dontAskAgain }),
							},
						})
					: undefined,
			},
		})
	},
})
