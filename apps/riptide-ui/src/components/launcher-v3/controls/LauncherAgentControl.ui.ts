import { type Component, type View, UiSchema } from '@effect/ui'
import { MenuInteraction, MenuTrigger } from '@effect/ui-kit/Menu'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { FastModeToggle } from '@humanlayer/ui/components/fast-mode-toggle.ui'
import type { AgentOption } from '@humanlayer/ui/constants/agents'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

export interface LauncherAgentModelOption {
	value: string
	label: string
	effortLevels: readonly string[]
	defaultEffort: string | null
}

export interface LauncherAgentProviderOption {
	agent: AgentOption
	agentLabel: string
	provider: ProviderOption
	models: readonly LauncherAgentModelOption[]
}

export interface LauncherAgentSelection {
	agent: AgentOption
	provider: ProviderOption
	model: string
	effort: string | null
}

const MENU_LABEL_CLASS = 'font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground'
const MENU_ITEM_CLASS = 'font-mono text-xs uppercase tracking-wider'

const providerKey = (agent: AgentOption, provider: ProviderOption) => `${agent}:${provider}`

export const LauncherAgentControlProps = Schema.Struct({
	agent: opaque<AgentOption>(),
	provider: opaque<ProviderOption>(),
	model: Schema.String,
	effort: Schema.NullOr(Schema.String),
	options: opaque<readonly LauncherAgentProviderOption[]>(),
	fastMode: Schema.Boolean,
	fastModeSupported: Schema.Boolean,
	disabled: Schema.optional(Schema.Boolean),
	// The prefix of the trigger and popup ids, which the detached triggers and their menus use to find each other.
	idPrefix: Schema.optional(Schema.String),
})

export const LauncherAgentControlModel = Schema.Struct({
	open: Schema.NullOr(Schema.Literals(['agent', 'model', 'effort'])),
	openMethod: MenuInteraction,
})

export const LauncherAgentControlMessage = UiSchema.TaggedEnum({
	PressedAgentTrigger: { method: MenuInteraction },
	PressedModelTrigger: { method: MenuInteraction },
	PressedEffortTrigger: { method: MenuInteraction },
	BlurredTrigger: {},
	RequestedCloseAgentMenu: {},
	RequestedCloseModelMenu: {},
	RequestedCloseEffortMenu: {},
	PickedAgent: { value: Schema.String },
	PickedModel: { value: Schema.String },
	PickedEffort: { value: Schema.String },
	ToggledFastMode: { enabled: Schema.Boolean },
})

export const LauncherAgentControlEvents = UiSchema.TaggedEnum({
	SelectedAgentSettings: {
		agent: opaque<AgentOption>(),
		provider: opaque<ProviderOption>(),
		model: Schema.String,
		effort: Schema.NullOr(Schema.String),
	},
	ChangedFastMode: { enabled: Schema.Boolean },
	Blurred: {},
})

const EffortMeter = <Msg>(
	h: Html.H<Msg>,
	input: { readonly level: string | null; readonly levels: readonly string[] },
) => {
	const filled = input.level ? input.levels.indexOf(input.level) + 1 : 0
	return h.span
		.attr('aria-hidden', 'true')
		.class('flex items-end gap-[2px]')
		.style({ height: '11px' })
		.children(
			input.levels.map((_, index) =>
				h.span
					.key(String(index))
					.class(index < filled ? 'bg-accent' : 'bg-muted-foreground/50')
					.style({ width: '2px', height: `${3 + index * 2}px` }),
			),
		)
}

const Chevron = <Msg>(h: Html.H<Msg>) => Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5 shrink-0 opacity-50' })

const select = (agent: LauncherAgentProviderOption, model: string): LauncherAgentSelection => ({
	agent: agent.agent,
	provider: agent.provider,
	model,
	effort: agent.models.find((option) => option.value === model)?.defaultEffort ?? null,
})

type Model = typeof LauncherAgentControlModel.Type
type Message = typeof LauncherAgentControlMessage.Type
type Events = typeof LauncherAgentControlEvents.Type
type Props = typeof LauncherAgentControlProps.Type
type Context = Component.Update<Model, Message, Events, Props>
type Payload<Tag extends Message['_tag']> = Extract<Message, { readonly _tag: Tag }>

// Both components below handle the same messages: the one with a slot is `LauncherAgentControlWithDialog`.
const controlUpdate = {
	// A press on an open menu's trigger closes it, as Radix's trigger did.
	PressedAgentTrigger: ($: Context, { method }: Payload<'PressedAgentTrigger'>) =>
		$.evolve({ open: $.model.open === 'agent' ? null : 'agent', openMethod: method }),
	PressedModelTrigger: ($: Context, { method }: Payload<'PressedModelTrigger'>) =>
		$.evolve({ open: $.model.open === 'model' ? null : 'model', openMethod: method }),
	PressedEffortTrigger: ($: Context, { method }: Payload<'PressedEffortTrigger'>) =>
		$.evolve({ open: $.model.open === 'effort' ? null : 'effort', openMethod: method }),
	BlurredTrigger: ($: Context) => $.emit(LauncherAgentControlEvents.Blurred()),
	RequestedCloseAgentMenu: ($: Context) => $.evolve({ open: (open) => (open === 'agent' ? null : open) }),
	RequestedCloseModelMenu: ($: Context) => $.evolve({ open: (open) => (open === 'model' ? null : open) }),
	RequestedCloseEffortMenu: ($: Context) => $.evolve({ open: (open) => (open === 'effort' ? null : open) }),
	PickedAgent: ($: Context, { value }: Payload<'PickedAgent'>) => {
		const agentOption = $.props.options.find((option) => providerKey(option.agent, option.provider) === value)
		const first = agentOption?.models[0]
		if (agentOption === undefined || first === undefined) {
			return $.evolve({ open: null })
		}
		return $.evolve({ open: null }).emit(
			LauncherAgentControlEvents.SelectedAgentSettings(select(agentOption, first.value)),
		)
	},
	PickedModel: ($: Context, { value }: Payload<'PickedModel'>) => {
		const selectedAgent = $.props.options.find(
			(option) => option.agent === $.props.agent && option.provider === $.props.provider,
		)
		if (selectedAgent === undefined) {
			return $.evolve({ open: null })
		}
		return $.evolve({ open: null }).emit(
			LauncherAgentControlEvents.SelectedAgentSettings(select(selectedAgent, value)),
		)
	},
	PickedEffort: ($: Context, { value }: Payload<'PickedEffort'>) =>
		$.evolve({ open: null }).emit(
			LauncherAgentControlEvents.SelectedAgentSettings({
				agent: $.props.agent,
				provider: $.props.provider,
				model: $.props.model,
				effort: value,
			}),
		),
	ToggledFastMode: ($: Context, { enabled }: Payload<'ToggledFastMode'>) =>
		$.emit(LauncherAgentControlEvents.ChangedFastMode({ enabled })),
}

// `dialog` is drawn last inside the root: the fast mode warning of `LauncherAgentControlWithDialog`, which React portalled out of the control.
const agentControlView = (
	h: Html.H<Message>,
	model: Model,
	props: Props,
	dialog: View.Content<Message> | undefined,
) => {
	const { agent, provider, model: selectedModelValue, effort, options, fastMode, fastModeSupported } = props
	const disabled = props.disabled ?? false
	const idPrefix = props.idPrefix ?? 'launcher-agent'

	const selectedAgent = options.find((option) => option.agent === agent && option.provider === provider)
	const selectedModel = selectedAgent?.models.find((option) => option.value === selectedModelValue)
	const effortLevels = selectedModel?.effortLevels ?? []
	const models = selectedAgent?.models ?? []

	const triggerId = (name: string) => `${idPrefix}-${name}-trigger`
	const popupId = (name: string) => `${idPrefix}-${name}-menu`
	const stateOf = (name: 'agent' | 'model' | 'effort') => (model.open === name ? 'open' : 'closed')

	// The triggers are drawn beside the menus (the kit's `MenuTrigger`), because three menus share one parent element. Radix's Trigger asChild keeps its own `data-slot` over the Button's.
	const trigger = (
		name: 'agent' | 'model' | 'effort',
		triggerClass: string,
		onPress: (method: typeof model.openMethod) => typeof LauncherAgentControlMessage.Type,
		label: string,
		title: string,
	) =>
		MenuTrigger(h, {
			element: Button(h, { variant: 'ghost', size: 'sm', type: 'button', class: triggerClass })
				.attrs({ id: triggerId(name), 'aria-label': label, title })
				.on('blur', LauncherAgentControlMessage.BlurredTrigger()),
			props: { open: model.open === name, popupId: popupId(name), disabled },
			onPress: ({ method }) => onPress(method),
		}).attrs({
			'data-slot': 'dropdown-menu-trigger',
			'data-state': stateOf(name),
			// MenuTrigger's own markers lapse while the menu is closed, so the kit cannot find the trigger to give focus back to; its `finalFocus` marker names it.
			'data-final-focus': popupId(name),
		})

	const menuProps = (name: 'agent' | 'model' | 'effort') => ({
		open: model.open === name,
		id: popupId(name),
		triggerId: triggerId(name),
		openMethod: model.openMethod,
		openReason: 'trigger-press' as const,
		align: 'end' as const,
		// Radix slides a popup that overflows along the trigger's edge; the kit would flip its alignment.
		collisionAvoidance: { align: 'shift', fallbackAxisSide: 'none' } as const,
	})

	return h.div.class('flex items-center gap-1').children(
		trigger(
			'agent',
			'h-7 min-w-0 gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
			(method) => LauncherAgentControlMessage.PressedAgentTrigger({ method }),
			'Agent',
			'Agent (Shift+A)',
		).children(h.span.class('truncate').children(selectedAgent?.agentLabel ?? agent), Chevron(h)),
		models.length > 0 &&
			trigger(
				'model',
				'h-7 min-w-0 max-w-full gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
				(method) => LauncherAgentControlMessage.PressedModelTrigger({ method }),
				'Model',
				'Model (Shift+M)',
			).children(h.span.class('truncate').children(selectedModel?.label ?? selectedModelValue), Chevron(h)),
		effortLevels.length > 0 &&
			trigger(
				'effort',
				'h-7 min-w-0 gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
				(method) => LauncherAgentControlMessage.PressedEffortTrigger({ method }),
				'Reasoning effort',
				'Reasoning effort (Shift+E)',
			).children(
				EffortMeter(h, { level: effort, levels: effortLevels }),
				h.span.class('truncate uppercase').children(effort ?? 'Effort'),
				Chevron(h),
			),
		fastModeSupported &&
			FastModeToggle(h, {
				key: 'fast-mode',
				props: { enabled: fastMode, disabled },
				onEmit: { Toggled: ({ next }) => LauncherAgentControlMessage.ToggledFastMode({ enabled: next }) },
			}),
		DropdownMenu(h, {
			key: 'agent-menu',
			props: {
				...menuProps('agent'),
				items: options.map((option) => {
					const value = providerKey(option.agent, option.provider)
					return {
						value,
						label: option.agentLabel,
						checked: selectedAgent !== undefined && value === providerKey(agent, provider),
					}
				}),
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => LauncherAgentControlMessage.RequestedCloseAgentMenu(),
				Picked: ({ value }) => LauncherAgentControlMessage.PickedAgent({ value }),
			},
			view: (menu) =>
				DropdownMenuContent(h, menu, {
					ariaLabel: 'Agent',
					class: 'w-48',
					children: [
						DropdownMenuLabel(h, { class: MENU_LABEL_CLASS }).children('Agent'),
						DropdownMenuRadioGroup(h, menu).children(
							options.map((option) => {
								const value = providerKey(option.agent, option.provider)
								return DropdownMenuRadioItem(h, menu, {
									value,
									checked: selectedAgent !== undefined && value === providerKey(agent, provider),
									class: MENU_ITEM_CLASS,
									children: [option.agentLabel],
								}).key(value)
							}),
						),
					],
				}),
		}),
		models.length > 0 &&
			DropdownMenu(h, {
				key: 'model-menu',
				props: {
					...menuProps('model'),
					items: models.map((option) => ({
						value: option.value,
						label: option.label,
						checked: option.value === selectedModelValue,
					})),
				},
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => LauncherAgentControlMessage.RequestedCloseModelMenu(),
					Picked: ({ value }) => LauncherAgentControlMessage.PickedModel({ value }),
				},
				view: (menu) =>
					DropdownMenuContent(h, menu, {
						ariaLabel: 'Model',
						class: 'w-56',
						children: [
							DropdownMenuLabel(h, { class: MENU_LABEL_CLASS }).children('Model'),
							DropdownMenuRadioGroup(h, menu).children(
								models.map((option) =>
									DropdownMenuRadioItem(h, menu, {
										value: option.value,
										checked: option.value === selectedModelValue,
										class: MENU_ITEM_CLASS,
										children: [option.label],
									}).key(option.value),
								),
							),
						],
					}),
			}),
		effortLevels.length > 0 &&
			DropdownMenu(h, {
				key: 'effort-menu',
				props: {
					...menuProps('effort'),
					items: effortLevels.map((level) => ({
						value: level,
						label: level,
						checked: level === (effort ?? ''),
					})),
				},
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => LauncherAgentControlMessage.RequestedCloseEffortMenu(),
					Picked: ({ value }) => LauncherAgentControlMessage.PickedEffort({ value }),
				},
				view: (menu) =>
					DropdownMenuContent(h, menu, {
						ariaLabel: 'Reasoning effort',
						class: 'w-44',
						children: [
							DropdownMenuLabel(h, { class: MENU_LABEL_CLASS }).children('Reasoning effort'),
							DropdownMenuRadioGroup(h, menu).children(
								effortLevels.map((level) =>
									DropdownMenuRadioItem(h, menu, {
										value: level,
										checked: level === (effort ?? ''),
										class: MENU_ITEM_CLASS,
										children: [
											h.span
												.class('flex items-center gap-2')
												.children(EffortMeter(h, { level, levels: effortLevels }), level),
											level === selectedModel?.defaultEffort
												? h.span
														.class(
															'ml-auto text-[9px] uppercase tracking-wider text-muted-foreground',
														)
														.children('default')
												: undefined,
										],
									}).key(level),
								),
							),
						],
					}),
			}),
		dialog,
	)
}

export const LauncherAgentControl = Html.component({
	name: 'LauncherAgentControl',
	props: LauncherAgentControlProps,
	model: LauncherAgentControlModel,
	message: LauncherAgentControlMessage,
	events: LauncherAgentControlEvents,
}).make({
	init: () => ({ open: null, openMethod: 'mouse' }),
	update: controlUpdate,
	view: (h, model) => agentControlView(h, model, h.props, undefined),
})

// The same control with a slot for the fast mode warning dialog (`LauncherAgentControlWired`): a component that places a slot cannot be a root, so a root mounts the one above.
export const LauncherAgentControlWithDialog = Html.component({
	name: 'LauncherAgentControlWithDialog',
	props: LauncherAgentControlProps,
	model: LauncherAgentControlModel,
	message: LauncherAgentControlMessage,
	events: LauncherAgentControlEvents,
	slots: ['dialog'],
}).make({
	init: () => ({ open: null, openMethod: 'mouse' }),
	update: controlUpdate,
	view: (h, model) => agentControlView(h, model, h.props, h.slots.dialog),
})
