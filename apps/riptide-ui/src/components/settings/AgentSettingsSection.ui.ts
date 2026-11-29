import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	type ClaudeEffortLevel,
	type CodexReasoningLevel,
	getDefaultEffort,
	getEffortCapability,
	getFastModeCapability,
} from '@humanlayer/ai/config'
import { SelectableModelProviderZodSchema } from '@humanlayer/schemas/model-provider'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { findXaiModelOption, getModelOptionsForAgentProvider } from '@humanlayer/ui/constants/models'
import { getVisibleProviderOptions } from '@humanlayer/ui/constants/providers'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getHumanLayerCliNpxCommand } from '@humanlayer/ui/lib/humanlayer-cli'
import { isDefinedError } from '@orpc/client'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { FastModeWarningDialog } from '@/components/FastModeWarningDialog.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { anyHostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import { type AgentType, type ModelType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { confirmFastModeToggle, decideFastModeToggle } from '@/hooks/useFastModeToggleGuard.ui'
import { buildConfig } from '@/lib/config'
import { createModelRegistry, type ModelRegistry } from '@/lib/model-registry'
import { AGENT_OPTIONS } from '@/lib/preferences'

const GROK_AUTH_COMMAND = getHumanLayerCliNpxCommand(buildConfig.type, 'fold auth xai login')

type SettingsState = ReturnType<typeof useSettingsStore.getState>
type ProviderType = SettingsState['defaultCodelayerProvider']
type XaiModel = SettingsState['defaultCodelayerXaiModel']
type UserSettingsInput = Parameters<ReturnType<typeof readApi>['client']['auth']['user']['settings']['update']>[0]

const selectAgentSettings = (state: SettingsState) => ({
	defaultAgent: state.defaultAgent,
	defaultClaudeCodeModel: state.defaultClaudeCodeModel,
	defaultClaudeCodeEffort: state.defaultClaudeCodeEffort,
	defaultCodelayerCodexModel: state.defaultCodelayerCodexModel,
	defaultCodelayerProvider: state.defaultCodelayerProvider,
	defaultCodelayerXaiModel: state.defaultCodelayerXaiModel,
	useFoldCodingAgent: state.useFoldCodingAgent,
	defaultCodelayerCodexEffort: state.defaultCodelayerCodexEffort,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	fastModeWarningAcknowledged: state.fastModeWarningAcknowledged,
})
type AgentSettings = ReturnType<typeof selectAgentSettings>

const sameSettings = (left: AgentSettings, right: AgentSettings) => {
	const rightValues = new Map(Object.entries(right))
	return Object.entries(left).every(([key, value]) => rightValues.get(key) === value)
}

// The write every settings control makes: reset the guard before applying so the authoritative response is fully applied.
export const updateUserSettings = (input: UserSettingsInput): Effect.Effect<void> =>
	Effect.suspend(() =>
		mutate(
			readApi().queryClient.auth.user.settings.update.mutationOptions({
				onSuccess: (data) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					useSettingsStore.getState().applyServerSettings(data)
				},
				onError: (error) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					if (isDefinedError(error) && error.code === 'FEATURE_DISABLED_BY_ORG') {
						toast.error('Feature disabled by organization')
					}
				},
			}),
			input,
		),
	).pipe(
		Effect.asVoid,
		Effect.catch(() => Effect.void),
	)

/** A saved default the host no longer offers still renders in the select instead of a blank trigger. */
const withStoredDefault = (
	options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
	stored: string,
	storedLabel: string,
): ReadonlyArray<{ readonly value: string; readonly label: string }> => {
	if (!stored || options.some((option) => option.value === stored)) {
		return options
	}
	return [...options, { value: stored, label: storedLabel }]
}

// When the model doesn't support the current effort, the effort falls back to that model's default: null when nothing changes.
const claudeEffortFallback = (
	models: ModelRegistry,
	model: ModelType,
	currentEffort: ClaudeEffortLevel,
): ClaudeEffortLevel | null => {
	const capabilities = models.capabilitiesOf({ agent: 'claude', provider: 'anthropic', model })
	if (!capabilities.effort.supported) {
		return null
	}
	// SAFETY: the claude agent's effort levels are ClaudeEffortLevel values.
	if ((capabilities.effort.levels as ClaudeEffortLevel[]).includes(currentEffort)) {
		return null
	}
	// SAFETY: the claude agent's default effort is a ClaudeEffortLevel.
	return (capabilities.defaultEffort as ClaudeEffortLevel | undefined) ?? null
}

const codexEffortFallback = (
	codexAgent: 'fold' | 'codelayer',
	model: ModelType,
	currentEffort: CodexReasoningLevel,
): CodexReasoningLevel | null => {
	const capability = getEffortCapability(codexAgent, 'codex', model)
	if (!capability.supported || capability.levels.includes(currentEffort)) {
		return null
	}
	return getDefaultEffort(codexAgent, 'codex', model) ?? null
}

const agentOf = (value: string): AgentType | undefined => AGENT_OPTIONS.find((option) => option.value === value)?.value

const AgentSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: opaque<AgentSettings>() },
	ChangedModels: { models: opaque<ModelRegistry>() },
	PickedDefaultAgent: { value: Schema.String },
	PickedClaudeCodeModel: { value: Schema.String },
	PickedClaudeCodeEffort: { value: Schema.String },
	PickedProvider: { value: Schema.String },
	PickedCodexModel: { value: Schema.String },
	PickedCodexEffort: { value: Schema.String },
	PickedGrokModel: { value: Schema.String },
	ToggledCodexFastMode: { checked: Schema.Boolean },
	RequestedOpenChangeFastModeWarning: { open: Schema.Boolean },
	ConfirmedFastModeWarning: { dontAskAgain: Schema.Boolean },
})

const SetDefaultAgent = Command.make(
	'app/settings/SetDefaultAgent',
	{ args: { agent: opaque<AgentType>() } },
	({ agent }) =>
		Effect.sync(() => {
			const store = useSettingsStore.getState()
			store.markMutationInFlight()
			store.setDefaultAgent(agent)
		}).pipe(Effect.andThen(updateUserSettings({ defaultAgent: agent })), Effect.as(Component.noop)),
)

// Also updates the legacy `defaultModel` for the server sync, then reconciles the effort to the new model.
const SetClaudeCodeModel = Command.make(
	'app/settings/SetClaudeCodeModel',
	{ args: { model: opaque<ModelType>(), effort: opaque<ClaudeEffortLevel | null>() } },
	({ model, effort }) =>
		Effect.sync(() => {
			const store = useSettingsStore.getState()
			store.setDefaultClaudeCodeModel(model)
			store.setDefaultModel(model)
			store.markMutationInFlight()
			if (effort !== null) {
				store.setDefaultClaudeCodeEffort(effort)
			}
		}).pipe(
			// SAFETY: the model comes from the registry's options, which are server model ids.
			Effect.andThen(
				updateUserSettings({ defaultModel: model as NonNullable<UserSettingsInput['defaultModel']> }),
			),
			Effect.as(Component.noop),
		),
)

const SetClaudeCodeEffort = Command.make(
	'app/settings/SetClaudeCodeEffort',
	{ args: { effort: opaque<ClaudeEffortLevel>() } },
	({ effort }) =>
		Effect.sync(() => useSettingsStore.getState().setDefaultClaudeCodeEffort(effort)).pipe(
			Effect.as(Component.noop),
		),
)

const SetProvider = Command.make(
	'app/settings/SetCodelayerProvider',
	{ args: { provider: opaque<ProviderType>() } },
	({ provider }) =>
		Effect.sync(() => useSettingsStore.getState().setDefaultCodelayerProvider(provider)).pipe(
			Effect.as(Component.noop),
		),
)

const SetCodexModel = Command.make(
	'app/settings/SetCodexModel',
	{ args: { model: opaque<ModelType>(), effort: opaque<CodexReasoningLevel | null>() } },
	({ model, effort }) =>
		Effect.sync(() => {
			const store = useSettingsStore.getState()
			store.setDefaultCodelayerCodexModel(model)
			if (effort !== null) {
				store.setDefaultCodelayerCodexEffort(effort)
			}
		}).pipe(Effect.as(Component.noop)),
)

const SetCodexEffort = Command.make(
	'app/settings/SetCodexEffort',
	{ args: { effort: opaque<CodexReasoningLevel>() } },
	({ effort }) =>
		Effect.sync(() => useSettingsStore.getState().setDefaultCodelayerCodexEffort(effort)).pipe(
			Effect.as(Component.noop),
		),
)

const SetXaiModel = Command.make('app/settings/SetXaiModel', { args: { model: opaque<XaiModel>() } }, ({ model }) =>
	Effect.sync(() => useSettingsStore.getState().setDefaultCodelayerXaiModel(model)).pipe(Effect.as(Component.noop)),
)

const setCodexFastMode = (enabled: boolean) =>
	Effect.sync(() => useSettingsStore.getState().setDefaultCodelayerCodexFastMode(enabled))

const SetCodexFastMode = Command.make(
	'app/settings/SetCodexFastMode',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) => setCodexFastMode(enabled).pipe(Effect.as(Component.noop)),
)

const ConfirmCodexFastMode = Command.make(
	'app/settings/ConfirmCodexFastMode',
	{ args: { dontAskAgain: Schema.Boolean } },
	({ dontAskAgain }) => confirmFastModeToggle(dontAskAgain, setCodexFastMode(true)).pipe(Effect.as(Component.noop)),
)

// A select in the settings page: `parent` is the trigger's parent with its other children already added, as the popup is drawn before the trigger inside it.
const SettingsSelect = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly id: string
		readonly value: string | undefined
		readonly items: ReadonlyArray<{ readonly value: string; readonly label: string }>
		readonly triggerClass: string
		readonly itemClass?: string | undefined
		readonly parent: ReturnType<Html.H<Msg>['div']['class']>
		readonly onPicked: (value: string) => NoInfer<Msg>
		readonly after?: C | undefined
	},
) =>
	Select(h, {
		key: input.key,
		props: { id: input.id, items: input.items, value: input.value },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => input.onPicked(value),
		},
		view: (select) =>
			input.parent.children(
				SelectContent(h, select, {
					children: input.items.map((item) =>
						SelectItem(h, select, { value: item.value, class: input.itemClass, children: [item.label] }),
					),
				}),
				SelectTrigger(h, select, { class: input.triggerClass, children: [SelectValue(h, select)] }),
				input.after,
			),
	})

const AgentSettingsSectionDef = Html.component({
	name: 'AgentSettingsSection',
	model: Schema.Struct({
		settings: opaque<AgentSettings>(),
		models: opaque<ModelRegistry>(),
		pendingEnable: Schema.Boolean,
	}),
	message: AgentSettingsSectionMessage,
})

const codexAgentOf = (settings: AgentSettings) => (settings.useFoldCodingAgent ? 'fold' : 'codelayer')

// The agent settings page. `AgentSettingsSection(h, { props: {} })`. The fast mode warning dialog is drawn at the end of the root, where React drew it beside it.
export const AgentSettingsSection = AgentSettingsSectionDef.make({
	init: () => ({
		settings: selectAgentSettings(useSettingsStore.getState()),
		models: createModelRegistry(null),
		pendingEnable: false,
	}),
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		PickedDefaultAgent: ($, { value }) => {
			const agent = agentOf(value)
			return agent === undefined ? $.model : $.run(SetDefaultAgent.make({ agent }))
		},
		PickedClaudeCodeModel: ($, { value }) => {
			// SAFETY: the options come from the registry, so the value is a model the store accepts.
			const model = value as ModelType
			const effort = claudeEffortFallback($.model.models, model, $.model.settings.defaultClaudeCodeEffort)
			return $.run(SetClaudeCodeModel.make({ model, effort }))
		},
		PickedClaudeCodeEffort: ($, { value }) =>
			// SAFETY: the options are the model's ClaudeEffortLevel values.
			$.run(SetClaudeCodeEffort.make({ effort: value as ClaudeEffortLevel })),
		PickedProvider: ($, { value }) => {
			const parsed = SelectableModelProviderZodSchema.safeParse(value)
			return parsed.success ? $.run(SetProvider.make({ provider: parsed.data })) : $.model
		},
		PickedCodexModel: ($, { value }) => {
			// SAFETY: the options come from the registry, so the value is a model the store accepts.
			const model = value as ModelType
			const effort = codexEffortFallback(
				codexAgentOf($.model.settings),
				model,
				$.model.settings.defaultCodelayerCodexEffort,
			)
			return $.run(SetCodexModel.make({ model, effort }))
		},
		PickedCodexEffort: ($, { value }) =>
			// SAFETY: the options are the model's CodexReasoningLevel values.
			$.run(SetCodexEffort.make({ effort: value as CodexReasoningLevel })),
		PickedGrokModel: ($, { value }) => {
			const model = findXaiModelOption(value)
			return model === undefined ? $.model : $.run(SetXaiModel.make({ model }))
		},
		ToggledCodexFastMode: ($, { checked }) =>
			decideFastModeToggle($.model.settings.fastModeWarningAcknowledged, checked) === 'warn'
				? $.evolve({ pendingEnable: true })
				: $.run(SetCodexFastMode.make({ enabled: checked })),
		RequestedOpenChangeFastModeWarning: ($, { open }) => $.evolve({ pendingEnable: open }),
		ConfirmedFastModeWarning: ($, { dontAskAgain }) =>
			$.evolve({ pendingEnable: false }).run(ConfirmCodexFastMode.make({ dontAskAgain })),
	},
	subscriptions: () => [
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, selectAgentSettings).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => AgentSettingsSectionMessage.ChangedSettings({ settings })),
			),
		),
		Subscription.make(
			'models',
			anyHostModelRegistryStream().pipe(
				Stream.map((models) => AgentSettingsSectionMessage.ChangedModels({ models })),
			),
		),
	],
	view: (h, { settings, models, pendingEnable }) => {
		const claudeCodeModelOptions = withStoredDefault(
			models.optionsFor({ agent: 'claude', provider: 'anthropic' }),
			settings.defaultClaudeCodeModel,
			models.labelOf({ agent: 'claude', provider: 'anthropic', model: settings.defaultClaudeCodeModel }),
		)
		const codexAgent = codexAgentOf(settings)
		const codexModelOptions = withStoredDefault(
			models.optionsFor({ agent: codexAgent, provider: 'codex' }),
			settings.defaultCodelayerCodexModel,
			models.labelOf({ agent: codexAgent, provider: 'codex', model: settings.defaultCodelayerCodexModel }),
		)
		const codexEffortCapability = getEffortCapability(codexAgent, 'codex', settings.defaultCodelayerCodexModel)
		// SAFETY: the codex agent's effort levels are CodexReasoningLevel values.
		const codexEffortLevels = codexEffortCapability.supported
			? (codexEffortCapability.levels as CodexReasoningLevel[])
			: []
		const selectedCodexEffort = codexEffortLevels.includes(settings.defaultCodelayerCodexEffort)
			? settings.defaultCodelayerCodexEffort
			: getDefaultEffort(codexAgent, 'codex', settings.defaultCodelayerCodexModel)
		const codexFastModeSupported = getFastModeCapability(
			codexAgent,
			'codex',
			settings.defaultCodelayerCodexModel,
		).supported
		const codelayerXaiModelOptions = getModelOptionsForAgentProvider({ agent: 'fold', provider: 'xai' })

		const claudeCodeCapabilities = models.capabilitiesOf({
			agent: 'claude',
			provider: 'anthropic',
			model: settings.defaultClaudeCodeModel,
		})
		const claudeCodeEffortCapability = claudeCodeCapabilities.effort
		// SAFETY: the claude agent's effort levels are ClaudeEffortLevel values.
		const claudeCodeEffortLevels = claudeCodeEffortCapability.supported
			? (claudeCodeEffortCapability.levels as ClaudeEffortLevel[])
			: []
		// SAFETY: the claude agent's default effort is a ClaudeEffortLevel.
		const claudeCodeFallbackEffort = claudeCodeCapabilities.defaultEffort as ClaudeEffortLevel | undefined
		const selectedClaudeCodeEffort = claudeCodeEffortLevels.includes(settings.defaultClaudeCodeEffort)
			? settings.defaultClaudeCodeEffort
			: claudeCodeFallbackEffort

		const agentItems = AGENT_OPTIONS.map((option) => ({
			value: option.value,
			label: settings.useFoldCodingAgent && option.value === 'codelayer' ? 'Fold' : option.label,
		}))
		const levelItems = (levels: ReadonlyArray<string>) => levels.map((level) => ({ value: level, label: level }))

		return h.div.class('space-y-8').children(
			SettingsSelect(h, {
				key: 'default-agent',
				id: 'default-agent',
				value: settings.defaultAgent,
				items: agentItems,
				triggerClass: 'w-[200px]',
				parent: h.div
					.class('space-y-2')
					.children(Label(h).attr('for', 'default-agent').children('Default Coding Agent')),
				onPicked: (value) => AgentSettingsSectionMessage.PickedDefaultAgent({ value }),
				after: [
					h.p
						.class('text-xs text-muted-foreground')
						.children('Choose which coding agent to use by default for new sessions.'),
				],
			}),
			h.section.class('space-y-3 p-4 rounded-lg border border-border/50 bg-muted/30').children(
				h.h3.class('text-sm font-semibold').children('Claude Code'),
				SettingsSelect(h, {
					key: 'claude-code-model',
					id: 'claude-code-model',
					value: settings.defaultClaudeCodeModel,
					items: claudeCodeModelOptions,
					triggerClass: 'w-[180px]',
					itemClass: 'uppercase',
					parent: h.div
						.class('flex items-center gap-4')
						.children(
							Label(h, { class: 'w-28 shrink-0 text-sm text-muted-foreground' })
								.attr('for', 'claude-code-model')
								.children('Default Model'),
						),
					onPicked: (value) => AgentSettingsSectionMessage.PickedClaudeCodeModel({ value }),
				}),
				claudeCodeEffortCapability.supported
					? SettingsSelect(h, {
							key: 'claude-code-effort',
							id: 'claude-code-effort',
							value: selectedClaudeCodeEffort,
							items: levelItems(claudeCodeEffortLevels),
							triggerClass: 'w-[180px]',
							parent: h.div
								.class('flex items-center gap-4')
								.children(
									Label(h, { class: 'w-28 shrink-0 text-sm text-muted-foreground' })
										.attr('for', 'claude-code-effort')
										.children('Default Effort'),
								),
							onPicked: (value) => AgentSettingsSectionMessage.PickedClaudeCodeEffort({ value }),
						})
					: h.div
							.class('flex items-center gap-4')
							.children(
								Label(h, { class: 'w-28 shrink-0 text-sm text-muted-foreground' })
									.attr('for', 'claude-code-effort')
									.children('Default Effort'),
								Button(h, { variant: 'outline', class: 'w-[180px] justify-start font-normal' })
									.disabled(true)
									.children('Not supported'),
							),
			),
			settings.useFoldCodingAgent
				? h.section.class('space-y-4 p-4 rounded-lg border border-border/50 bg-muted/30').children(
						h.h3.class('text-sm font-semibold').children('Fold Providers'),
						SettingsSelect(h, {
							key: 'codelayer-provider',
							id: 'codelayer-provider',
							value: settings.defaultCodelayerProvider === 'xai' ? 'xai' : 'codex',
							items: getVisibleProviderOptions(true),
							triggerClass: 'w-[180px]',
							parent: h.div
								.class('flex items-center gap-4')
								.children(
									Label(h, { class: 'w-32 shrink-0 text-sm text-muted-foreground' })
										.attr('for', 'codelayer-provider')
										.children('Default Provider'),
								),
							onPicked: (value) => AgentSettingsSectionMessage.PickedProvider({ value }),
						}),
					)
				: undefined,
			h.section.class('space-y-4 p-4 rounded-lg border border-border/50 bg-muted/30').children(
				h.h3.class('text-sm font-semibold').children('Codex'),
				h.div.class('space-y-3').children(
					SettingsSelect(h, {
						key: 'codelayer-codex-model',
						id: 'codelayer-codex-model',
						value: settings.defaultCodelayerCodexModel,
						items: codexModelOptions,
						triggerClass: 'w-[180px]',
						itemClass: 'uppercase',
						parent: h.div
							.class('flex items-center gap-4')
							.children(
								Label(h, { class: 'w-32 shrink-0 text-sm text-muted-foreground' })
									.attr('for', 'codelayer-codex-model')
									.children('Default Model'),
							),
						onPicked: (value) => AgentSettingsSectionMessage.PickedCodexModel({ value }),
					}),
					SettingsSelect(h, {
						key: 'codelayer-codex-effort',
						id: 'codelayer-codex-effort',
						value: selectedCodexEffort,
						items: levelItems(codexEffortLevels),
						triggerClass: 'w-[180px]',
						parent: h.div
							.class('flex items-center gap-4')
							.children(
								Label(h, { class: 'w-32 shrink-0 text-sm text-muted-foreground' })
									.attr('for', 'codelayer-codex-effort')
									.children('Default Effort'),
							),
						onPicked: (value) => AgentSettingsSectionMessage.PickedCodexEffort({ value }),
					}),
					codexFastModeSupported
						? h.div.class('flex items-center justify-between gap-4').children(
								Label(h, { class: 'text-sm text-muted-foreground' })
									.attr('for', 'codelayer-codex-fast-mode')
									.children('Default Fast Mode'),
								Switch(h, {
									checked: settings.defaultCodelayerCodexFastMode,
									onCheckedChange: (checked) =>
										AgentSettingsSectionMessage.ToggledCodexFastMode({ checked }),
								}).attr('id', 'codelayer-codex-fast-mode'),
							)
						: undefined,
				),
			),
			settings.useFoldCodingAgent
				? h.section.class('space-y-4 p-4 rounded-lg border border-border/50 bg-muted/30').children(
						h.h3.class('text-sm font-semibold').children('Grok'),
						SettingsSelect(h, {
							key: 'codelayer-xai-model',
							id: 'codelayer-xai-model',
							value: settings.defaultCodelayerXaiModel,
							items: codelayerXaiModelOptions,
							triggerClass: 'w-[180px]',
							parent: h.div
								.class('flex items-center gap-4')
								.children(
									Label(h, { class: 'w-32 shrink-0 text-sm text-muted-foreground' })
										.attr('for', 'codelayer-xai-model')
										.children('Default Model'),
								),
							onPicked: (value) => AgentSettingsSectionMessage.PickedGrokModel({ value }),
						}),
						h.div
							.class('pt-4 border-t border-border/50')
							.children(
								h.p
									.class('mb-2 text-sm text-muted-foreground')
									.children('Authenticate Grok before using:'),
								h.div
									.class('bg-muted/50 rounded-md p-3 font-mono text-xs break-all')
									.children(GROK_AUTH_COMMAND),
							),
					)
				: undefined,
			FastModeWarningDialog(h, {
				props: { open: pendingEnable },
				onEmit: {
					RequestedOpenChange: ({ open }) =>
						AgentSettingsSectionMessage.RequestedOpenChangeFastModeWarning({ open }),
					Confirmed: ({ dontAskAgain }) =>
						AgentSettingsSectionMessage.ConfirmedFastModeWarning({ dontAskAgain }),
				},
			}),
		)
	},
})
