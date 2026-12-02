import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SelectableModelProviderZodSchema } from '@humanlayer/schemas/model-provider'
import { FastModeToggle } from '@humanlayer/ui/components/fast-mode-toggle.ui'
import { Field, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { AGENT_LABELS, AGENT_OPTIONS } from '@humanlayer/ui/constants/agents'
import { getVisibleProviderOptions, PROVIDER_LABELS } from '@humanlayer/ui/constants/providers'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Data, Effect, Queue, Schema, Stream } from 'effect'
import type { UseFormReturn } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { hostModelRegistryStream } from '@/hooks/live-queries/use-model-registry.ui'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { type AgentType, type ModelType, type ProviderType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { guardCodingAgentSetup } from '@/hooks/use-coding-agent-setup-guard.ui'
import { codingAgentSetupHostStream } from '@/hooks/use-coding-agent-setup-host.ui'
import {
	getDefaultModelForProvider,
	getDefaultSessionEffort,
	getDefaultSessionFastMode,
	getLaunchConfigurationForCodingAgent,
} from '@/lib/auto-advance'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'
import { createModelRegistry, type ModelRegistry } from '@/lib/model-registry'

type SettingsState = ReturnType<typeof useSettingsStore.getState>

// The settings the section read through `useSettingsStore` selectors.
const settingsOf = (state: SettingsState) => ({
	defaultClaudeCodeModel: state.defaultClaudeCodeModel,
	defaultCodelayerProvider: state.defaultCodelayerProvider,
	defaultCodelayerAnthropicModel: state.defaultCodelayerAnthropicModel,
	defaultCodelayerCopilotModel: state.defaultCodelayerCopilotModel,
	defaultCodelayerCodexModel: state.defaultCodelayerCodexModel,
	defaultCodelayerXaiModel: state.defaultCodelayerXaiModel,
	defaultCodelayerFirepassModel: state.defaultCodelayerFirepassModel,
	defaultClaudeCodeEffort: state.defaultClaudeCodeEffort,
	defaultCodelayerAnthropicEffort: state.defaultCodelayerAnthropicEffort,
	defaultCodelayerCodexEffort: state.defaultCodelayerCodexEffort,
	defaultClaudeCodeFastMode: state.defaultClaudeCodeFastMode,
	defaultCodelayerCodexFastMode: state.defaultCodelayerCodexFastMode,
	useFoldCodingAgent: state.useFoldCodingAgent,
})
type Settings = ReturnType<typeof settingsOf>

const sameSettings = (left: Settings, right: Settings) => {
	const rightValues = new Map(Object.entries(right))
	return Object.entries(left).every(([key, value]) => rightValues.get(key) === value)
}

interface FormSnapshot {
	readonly workflow: string | undefined
	readonly codingAgent: AgentType | undefined
	readonly provider: ProviderType
	readonly model: string
	readonly effort: string | undefined
	readonly fastMode: boolean | undefined
}

// `useWatch` on `workflow`, `codingAgent`, `provider`, `model`, `effort` and `fastMode`. `null` while the store holds no form.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot | null =>
	form === null
		? null
		: {
				workflow: form.getValues('workflow'),
				codingAgent: form.getValues('codingAgent'),
				provider: form.getValues('provider'),
				model: form.getValues('model'),
				effort: form.getValues('effort'),
				fastMode: form.getValues('fastMode'),
			}

const sameSnapshot = (left: FormSnapshot | null, right: FormSnapshot | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.workflow === right.workflow &&
		left.codingAgent === right.codingAgent &&
		left.provider === right.provider &&
		left.model === right.model &&
		left.effort === right.effort &&
		left.fastMode === right.fastMode)

// The form is set into the store on mount and cleared on unmount; its values are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot | null> =>
	form === null
		? Stream.make(null)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			}).pipe(Stream.changesWith(sameSnapshot))

// What to do once the coding-agent setup guard lets the user continue.
type AfterSetupGuard = Data.TaggedEnum<{
	ChangeAgent: { readonly agent: AgentType }
	ChangeProvider: { readonly provider: ProviderType }
}>
const AfterSetupGuard = Data.taggedEnum<AfterSetupGuard>()

export const AgentConfigSectionProps = Schema.Struct({
	/** The daemon host that will run the initial session. Setup acknowledgements are host-scoped. */
	hostId: Schema.String,
})

// The fast mode warning dialog is rendered at the parent level, so the toggle is reported to it.
export const AgentConfigSectionEvents = UiSchema.TaggedEnum({
	ToggledFastMode: { next: Schema.Boolean },
})

const AgentConfigSectionModel = Schema.Struct({
	form: opaque<FormSnapshot | null>(),
	isSubmitting: Schema.Boolean,
	settings: opaque<Settings>(),
	setupHost: opaque<CodingAgentSetupHost | null>(),
	models: opaque<ModelRegistry>(),
})

const AgentConfigSectionMessage = UiSchema.TaggedEnum({
	ChangedForm: { form: opaque<FormSnapshot | null>() },
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	ChangedSettings: { settings: opaque<Settings>() },
	ChangedSetupHost: { host: opaque<CodingAgentSetupHost | null>() },
	ChangedModels: { models: opaque<ModelRegistry>() },
	PickedCodingAgent: { value: Schema.String },
	PickedProvider: { value: Schema.String },
	PickedModel: { value: Schema.String },
	PickedEffort: { value: Schema.String },
	ToggledFastModeToggle: { next: Schema.Boolean },
	ContinuedAfterSetupGuard: { then: opaque<AfterSetupGuard>() },
})
type Message = typeof AgentConfigSectionMessage.Type

interface Defaults {
	readonly settings: Settings
	readonly models: ModelRegistry
}

// Helper to get default model for a provider.
const getDefaultModel = ({ settings }: Defaults, agent: AgentType, provider: ProviderType): ModelType => {
	if (agent === 'claude') {
		return settings.defaultClaudeCodeModel
	}
	return getDefaultModelForProvider({
		provider,
		defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
		defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
		defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
		defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
		defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
	})
}

// Helper to get default effort for agent/provider/model.
const getLaunchEffort = ({ settings, models }: Defaults, agent: AgentType, provider: ProviderType, model: string) =>
	getDefaultSessionEffort({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeEffort: settings.defaultClaudeCodeEffort,
		defaultCodelayerAnthropicEffort: settings.defaultCodelayerAnthropicEffort,
		defaultCodelayerCodexEffort: settings.defaultCodelayerCodexEffort,
		models,
	})

// Helper to get default fast mode for agent/provider/model.
const getLaunchFastMode = ({ settings, models }: Defaults, agent: AgentType, provider: ProviderType, model: string) =>
	getDefaultSessionFastMode({
		codingAgent: agent,
		provider,
		model,
		defaultClaudeCodeFastMode: settings.defaultClaudeCodeFastMode,
		defaultCodelayerCodexFastMode: settings.defaultCodelayerCodexFastMode,
		models,
	})

const launchConfigurationOf = (settings: Settings, codingAgent: AgentType) =>
	getLaunchConfigurationForCodingAgent({
		codingAgent,
		defaultClaudeCodeModel: settings.defaultClaudeCodeModel,
		defaultCodelayerProvider: settings.defaultCodelayerProvider,
		defaultCodelayerAnthropicModel: settings.defaultCodelayerAnthropicModel,
		defaultCodelayerCopilotModel: settings.defaultCodelayerCopilotModel,
		defaultCodelayerCodexModel: settings.defaultCodelayerCodexModel,
		defaultCodelayerXaiModel: settings.defaultCodelayerXaiModel,
		defaultCodelayerFirepassModel: settings.defaultCodelayerFirepassModel,
		useFoldCodingAgent: settings.useFoldCodingAgent,
	})

const agentOf = (value: string): AgentType | undefined =>
	value === 'claude' || value === 'codelayer' || value === 'fold' ? value : undefined

const applyAgentDefaults = (
	form: UseFormReturn<NewTaskFormV2Input>,
	defaults: Defaults,
	agent: AgentType,
	provider: ProviderType,
	model: string,
) => {
	form.setValue('effort', getLaunchEffort(defaults, agent, provider, model), {
		shouldDirty: true,
		shouldValidate: true,
	})
	form.setValue('fastMode', getLaunchFastMode(defaults, agent, provider, model), {
		shouldDirty: true,
		shouldValidate: true,
	})
}

const DefaultsArgs = { settings: opaque<Settings>(), models: opaque<ModelRegistry>() }

// `handleCodingAgentChange`.
const ApplyCodingAgent = Command.make(
	'app/new-task-form/ApplyCodingAgent',
	{ args: { agent: opaque<AgentType>(), ...DefaultsArgs } },
	({ agent, settings, models }) =>
		Effect.sync(() => {
			const form = useNewTaskFormStore.getState().form
			if (!form) {
				return Component.noop
			}
			const launchConfig = launchConfigurationOf(settings, agent)
			form.setValue('codingAgent', agent)
			form.setValue('provider', launchConfig.provider)
			form.setValue('model', launchConfig.model)
			applyAgentDefaults(form, { settings, models }, agent, launchConfig.provider, launchConfig.model)
			return Component.noop
		}),
)

// The `onContinue` of `handleProviderChange`.
const ApplyProvider = Command.make(
	'app/new-task-form/ApplyProvider',
	{ args: { provider: opaque<ProviderType>(), ...DefaultsArgs } },
	({ provider, settings, models }) =>
		Effect.sync(() => {
			const form = useNewTaskFormStore.getState().form
			if (!form) {
				return Component.noop
			}
			const nextAgent = settings.useFoldCodingAgent ? 'fold' : 'codelayer'
			const nextModel = getDefaultModel({ settings, models }, nextAgent, provider)
			form.setValue('codingAgent', nextAgent)
			form.setValue('provider', provider)
			form.setValue('model', nextModel)
			applyAgentDefaults(form, { settings, models }, nextAgent, provider, nextModel)
			return Component.noop
		}),
)

// `handleModelChange`.
const ApplyModel = Command.make(
	'app/new-task-form/ApplyModel',
	{ args: { value: Schema.String, ...DefaultsArgs } },
	({ value, settings, models }) =>
		Effect.sync(() => {
			const form = useNewTaskFormStore.getState().form
			if (!form) {
				return Component.noop
			}
			const agent = form.getValues('codingAgent')
			const provider = form.getValues('provider')
			form.setValue('model', value)
			applyAgentDefaults(form, { settings, models }, agent, provider, value)
			return Component.noop
		}),
)

// `handleEffortChange`.
const ApplyEffort = Command.make('app/new-task-form/ApplyEffort', { args: { value: Schema.String } }, ({ value }) =>
	Effect.sync(() => {
		useNewTaskFormStore.getState().form?.setValue('effort', value, { shouldDirty: true })
		return Component.noop
	}),
)

// `guardSetup(...)`: `onContinue` may run at once or after the setup dialog, so the Command stays open until then.
const GuardCodingAgentSetup = Command.make(
	'app/new-task-form/GuardCodingAgentSetup',
	{
		args: {
			agent: Schema.Literals(['codelayer', 'fold']),
			provider: opaque<ProviderType>(),
			host: Schema.NullOr(opaque<CodingAgentSetupHost>()),
			then: opaque<AfterSetupGuard>(),
		},
		stream: true,
	},
	({ agent, provider, host, then }) =>
		Stream.callback<Message>((queue) =>
			guardCodingAgentSetup({
				agent,
				provider,
				host,
				onContinue: () => {
					Queue.offerUnsafe(queue, AgentConfigSectionMessage.ContinuedAfterSetupGuard({ then }))
					Queue.endUnsafe(queue)
				},
				onCancel: () => {
					Queue.endUnsafe(queue)
				},
			}),
		),
)

interface SelectItemData {
	readonly value: string
	readonly label: string
}

// One labelled select: the owner's closure returns the field, which is the trigger's parent, with the popup drawn before the trigger.
const ConfigSelect = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly label: string
		readonly items: ReadonlyArray<SelectItemData>
		readonly value: string | undefined
		readonly placeholder?: string | undefined
		readonly disabled: boolean
		readonly triggerClass?: string | undefined
		readonly itemClass?: string | undefined
		readonly onPicked: (value: string) => NoInfer<Msg>
	},
) =>
	Select(h, {
		key: input.key,
		props: {
			items: input.items,
			value: input.value,
			placeholder: input.placeholder,
			disabled: input.disabled,
		},
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => input.onPicked(value),
		},
		view: (select) =>
			Field(h).children(
				FieldLabel(h).children(input.label),
				// The field's `[&>*]:w-full` would stretch the popup drawn in place to the viewport; Radix portalled it out of the field.
				SelectContent(h, select, {
					children: input.items.map((item) =>
						SelectItem(h, select, { value: item.value, class: input.itemClass, children: [item.label] }),
					),
				}).class('!w-auto'),
				SelectTrigger(h, select, { class: input.triggerClass, children: [SelectValue(h, select)] }),
			),
	})

const levelItems = (levels: ReadonlyArray<string>): ReadonlyArray<SelectItemData> =>
	levels.map((level) => ({ value: level, label: level }))

// Section component for agent, provider, model, effort, and fast mode settings.
//   AgentConfigSection(h, { props: { hostId }, onEmit: { ToggledFastMode: ({ next }) => msg } })
// It subscribes to the form and the stores itself. It draws nothing outside the guided workflows.
export const AgentConfigSection = Html.component({
	name: 'AgentConfigSection',
	props: AgentConfigSectionProps,
	model: AgentConfigSectionModel,
	message: AgentConfigSectionMessage,
	events: AgentConfigSectionEvents,
}).make({
	init: () => ({
		form: readSnapshot(useNewTaskFormStore.getState().form),
		isSubmitting: useNewTaskFormStore.getState().submitState.isSubmitting,
		settings: settingsOf(useSettingsStore.getState()),
		setupHost: null,
		models: createModelRegistry(null),
	}),
	update: {
		ChangedForm: ($, { form }) => $.evolve({ form }),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedSetupHost: ($, { host }) => $.evolve({ setupHost: host }),
		ChangedModels: ($, { models }) => $.evolve({ models }),
		PickedCodingAgent: ($, { value }) => {
			const agent = agentOf(value)
			if (agent === undefined) {
				return $.model
			}
			if (agent === 'codelayer' || agent === 'fold') {
				return $.run(
					GuardCodingAgentSetup.make({
						agent,
						provider: launchConfigurationOf($.model.settings, agent).provider,
						host: $.model.setupHost,
						then: AfterSetupGuard.ChangeAgent({ agent }),
					}),
				)
			}
			return $.run(ApplyCodingAgent.make({ agent, settings: $.model.settings, models: $.model.models }))
		},
		PickedProvider: ($, { value }) => {
			const provider = SelectableModelProviderZodSchema.safeParse(value)
			if (!provider.success) {
				return $.model
			}
			return $.run(
				GuardCodingAgentSetup.make({
					agent: $.model.settings.useFoldCodingAgent ? 'fold' : 'codelayer',
					provider: provider.data,
					host: $.model.setupHost,
					then: AfterSetupGuard.ChangeProvider({ provider: provider.data }),
				}),
			)
		},
		PickedModel: ($, { value }) =>
			$.run(ApplyModel.make({ value, settings: $.model.settings, models: $.model.models })),
		PickedEffort: ($, { value }) => $.run(ApplyEffort.make({ value })),
		ToggledFastModeToggle: ($, { next }) => $.emit(AgentConfigSectionEvents.ToggledFastMode({ next })),
		ContinuedAfterSetupGuard: ($, { then }) =>
			AfterSetupGuard.$match(then, {
				ChangeAgent: ({ agent }) =>
					$.run(ApplyCodingAgent.make({ agent, settings: $.model.settings, models: $.model.models })),
				ChangeProvider: ({ provider }) =>
					$.run(ApplyProvider.make({ provider, settings: $.model.settings, models: $.model.models })),
			}),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((form) => AgentConfigSectionMessage.ChangedForm({ form })),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => AgentConfigSectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, settingsOf).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => AgentConfigSectionMessage.ChangedSettings({ settings })),
			),
		),
		Subscription.make('setup-host', [props.hostId], ([hostId]) =>
			codingAgentSetupHostStream(hostId).pipe(
				Stream.map((host) => AgentConfigSectionMessage.ChangedSetupHost({ host })),
			),
		),
		Subscription.make('models', [props.hostId], ([hostId]) =>
			hostModelRegistryStream(hostId).pipe(
				Stream.map((models) => AgentConfigSectionMessage.ChangedModels({ models })),
			),
		),
	],
	view: (h, model) => {
		const { form, isSubmitting, settings, models } = model
		if (form === null) {
			return h.text('')
		}
		const { workflow, codingAgent, provider, effort, fastMode } = form

		// Only show for guided workflows
		const showAgentConfig =
			workflow === 'rpi' || workflow === 'outline_only' || workflow === 'prd_tdd' || workflow === 'oneshot'
		if (!showAgentConfig) {
			return h.text('')
		}

		const defaults = { settings, models }
		const effectiveCodingAgent = settings.useFoldCodingAgent && codingAgent === 'codelayer' ? 'fold' : codingAgent
		const filteredModels = models.optionsFor({ agent: effectiveCodingAgent, provider })
		const modelIsSelectable = filteredModels.some((option) => option.value === form.model)
		const selectedModel = modelIsSelectable
			? form.model
			: effectiveCodingAgent && provider
				? getDefaultModel(defaults, effectiveCodingAgent, provider)
				: form.model

		const selectedModelCapabilities = models.capabilitiesOf({
			agent: effectiveCodingAgent,
			provider,
			model: selectedModel,
		})
		const effortCapability = selectedModelCapabilities.effort
		const fastModeCapability = selectedModelCapabilities.fastMode

		const getSelectedEffort = () => {
			if (!effortCapability.supported || !effectiveCodingAgent || !provider || !selectedModel) {
				return undefined
			}
			if (effort && (effortCapability.levels as string[]).includes(effort)) {
				return effort
			}
			return getLaunchEffort(defaults, effectiveCodingAgent, provider, selectedModel)
		}
		const selectedEffort = getSelectedEffort()
		const selectedFastMode =
			fastModeCapability.supported && effectiveCodingAgent && provider && selectedModel
				? (fastMode ?? getLaunchFastMode(defaults, effectiveCodingAgent, provider, selectedModel) ?? false)
				: (fastMode ?? false)

		const agentItems = (
			settings.useFoldCodingAgent
				? AGENT_OPTIONS.map((option) => (option.value === 'codelayer' ? { value: 'fold' as const } : option))
				: AGENT_OPTIONS
		).map((option) => ({ value: option.value, label: AGENT_LABELS[option.value] }))

		const agentSelect = ConfigSelect(h, {
			key: 'agent',
			label: 'Coding Agent',
			items: agentItems,
			value: effectiveCodingAgent,
			disabled: isSubmitting,
			onPicked: (value) => AgentConfigSectionMessage.PickedCodingAgent({ value }),
		})

		const modelSelect = ConfigSelect(h, {
			key: 'model',
			label: 'Model',
			items: filteredModels.map((option) => ({ value: option.value, label: option.label })),
			value: selectedModel,
			disabled: isSubmitting,
			onPicked: (value) => AgentConfigSectionMessage.PickedModel({ value }),
		})

		const providerSelect =
			settings.useFoldCodingAgent && effectiveCodingAgent === 'fold'
				? ConfigSelect(h, {
						key: 'provider',
						label: 'Provider',
						items: getVisibleProviderOptions(true).map((option) => ({
							value: option.value,
							label: PROVIDER_LABELS[option.value],
						})),
						value: provider,
						disabled: isSubmitting,
						onPicked: (value) => AgentConfigSectionMessage.PickedProvider({ value }),
					})
				: null

		// EffortField: nothing when the model has no effort levels.
		const effortField = () =>
			effortCapability.supported
				? ConfigSelect(h, {
						key: 'effort',
						label: 'Effort',
						items: levelItems(effortCapability.levels),
						value: selectedEffort ?? '',
						placeholder: 'Select effort',
						disabled: isSubmitting,
						triggerClass: 'uppercase',
						itemClass: 'uppercase',
						onPicked: (value) => AgentConfigSectionMessage.PickedEffort({ value }),
					})
				: null

		// Claude Code: single row [Coding Agent] [Model] [Effort?]. Fast Mode is never shown.
		if (codingAgent === 'claude') {
			return h.div
				.class(cn('grid gap-4', effortCapability.supported ? 'md:grid-cols-3' : 'md:grid-cols-2'))
				.children(agentSelect, modelSelect, effortField())
		}

		return h.div.class('space-y-4').children(
			h.div
				.class(cn('grid gap-4', providerSelect ? 'md:grid-cols-3' : 'md:grid-cols-2'))
				.children(agentSelect, providerSelect, modelSelect),
			(effortCapability.supported || fastModeCapability.supported) &&
				h.div.class('grid gap-4 md:grid-cols-2').children(
					h.div.class('md:col-start-2').children(
						h.div.class('flex items-end gap-2').children(
							effortCapability.supported && h.div.class('flex-1 min-w-0').children(effortField()),
							fastModeCapability.supported &&
								FastModeToggle(h, {
									props: { enabled: selectedFastMode, disabled: isSubmitting, className: 'h-9 px-3' },
									onEmit: {
										Toggled: ({ next }) =>
											AgentConfigSectionMessage.ToggledFastModeToggle({ next }),
									},
								}),
						),
					),
				),
		)
	},
})
