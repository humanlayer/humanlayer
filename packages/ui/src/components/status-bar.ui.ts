import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { MenuInteraction, MenuTrigger } from '@effect/ui-kit/Menu'
import { Schema } from 'effect'
import { Pencil } from 'lucide'

import { AGENT_OPTIONS, launcherProviderForAgent, type AgentOption } from '../constants/agents'
import { getModelOptionsForAgentProvider, modelLabel, type ModelPickerOption } from '../constants/models'
import type { ProviderOption } from '../constants/providers'
import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from './dropdown-menu.ui'
import { EffortSelector, StopTriggerKeyPropagation } from './effort-selector.ui'
import { FastModeToggle } from './fast-mode-toggle.ui'

export type SessionStatus = 'draft' | 'running' | 'ready_for_input' | 'failed' | 'interrupted'
export interface StatusBarAgentOption {
  agent: AgentOption
  provider: ProviderOption
  label: string
}

export const STATUS_STYLES: Record<SessionStatus, string> = {
  draft: 'text-muted-foreground',
  running: 'text-[var(--terminal-warning)]',
  ready_for_input: 'text-[var(--terminal-success)]',
  failed: 'text-[var(--terminal-error)]',
  interrupted: 'text-[var(--terminal-warning)]',
}

export const STATUS_LABELS: Record<SessionStatus, string> = {
  draft: 'DRAFT',
  running: 'RUNNING',
  ready_for_input: 'READY',
  failed: 'FAILED',
  interrupted: 'INTERRUPTED',
}

const MENU_ITEM_CLASS = 'font-mono uppercase text-xs tracking-wider'

type EffortCapability = { readonly supported: false } | { readonly supported: true; readonly levels: readonly string[] }

export const StatusBarProps = Schema.Struct({
  status: Schema.Literals(['draft', 'running', 'ready_for_input', 'failed', 'interrupted']),
  statusText: Schema.optional(Schema.String),
  statusClassName: Schema.optional(Schema.String),
  model: Schema.String,
  /** Picker rows from the selected host's runtime catalog; falls back to the bundled list. */
  modelOptions: Schema.optional(opaque<ReadonlyArray<ModelPickerOption>>()),
  disabled: Schema.optional(Schema.Boolean),
  /** Controlled open state for the model selector dropdown. */
  modelSelectorOpen: Schema.optional(Schema.Boolean),
  agent: Schema.optional(opaque<AgentOption>()),
  provider: Schema.optional(opaque<ProviderOption>()),
  /** User-facing agent choices. Each option maps to an agent/provider pair. */
  agentOptions: Schema.optional(opaque<readonly StatusBarAgentOption[]>()),
  // The React props `onAgentChange` and `onAgentProviderChange`: the agent selector shows only when a handler exists.
  agentChangeable: Schema.optional(Schema.Boolean),
  effort: Schema.optional(Schema.NullOr(Schema.String)),
  /** Capability descriptor for effort: when `supported` is true the effort selector renders. */
  effortCapability: Schema.optional(opaque<EffortCapability>()),
  // The React prop `onEffortChange`: the effort selector shows only when a handler exists.
  effortChangeable: Schema.optional(Schema.Boolean),
  /** Controlled open state for the effort selector dropdown. */
  effortSelectorOpen: Schema.optional(Schema.Boolean),
  fastMode: Schema.optional(Schema.Boolean),
  /** Capability descriptor for Fast Mode: when `supported` is true the toggle renders. */
  fastModeCapability: Schema.optional(Schema.Struct({ supported: Schema.Boolean })),
  // The React prop `onFastModeChange`: the toggle shows only when a handler exists.
  fastModeChangeable: Schema.optional(Schema.Boolean),
})

export const StatusBarEvents = UiSchema.TaggedEnum({
  PickedAgent: { option: opaque<StatusBarAgentOption>() },
  PickedModel: { model: Schema.String },
  RequestedOpenModelSelector: {},
  RequestedCloseModelSelector: {},
  PickedEffort: { effort: Schema.String },
  RequestedOpenEffortSelector: {},
  RequestedCloseEffortSelector: {},
  ToggledFastMode: { next: Schema.Boolean },
})

const StatusBarMessage = UiSchema.TaggedEnum({
  PressedAgentTrigger: { method: MenuInteraction },
  PressedModelTrigger: { method: MenuInteraction },
  RequestedCloseAgentMenu: {},
  RequestedCloseModelMenu: {},
  PickedAgentMenuItem: { value: Schema.String },
  PickedModelMenuItem: { value: Schema.String },
  PickedEffortLevel: { effort: Schema.String },
  RequestedOpenEffortLevels: {},
  RequestedCloseEffortLevels: {},
  ToggledFastModeToggle: { next: Schema.Boolean },
})

const agentValue = (option: { readonly agent: string; readonly provider: string }) =>
  `${option.agent}:${option.provider}`

const defaultAgentOptions = (): readonly StatusBarAgentOption[] =>
  AGENT_OPTIONS.map((option) => ({
    agent: option.value,
    provider: launcherProviderForAgent(option.value),
    label: option.label,
  }))

// Draw it as `StatusBar(h, { props: { status, model, ... }, onEmit: { PickedModel: ({ model }) => msg, ... } })`.
// The model menu's `open` is controlled when `modelSelectorOpen` is given, as the React prop was: the owner then only reports the request. The effort selector's `effortSelectorOpen` is passed through to it.
export const StatusBar = Html.component({
  name: 'UiStatusBar',
  props: StatusBarProps,
  model: Schema.Struct({
    open: Schema.NullOr(Schema.Literals(['agent', 'model'])),
    openMethod: MenuInteraction,
  }),
  message: StatusBarMessage,
  events: StatusBarEvents,
}).make({
  init: () => ({ open: null, openMethod: 'mouse' }),
  update: {
    // A press on an open menu's trigger closes it, as Radix's trigger did.
    PressedAgentTrigger: ($, { method }) =>
      $.evolve({ open: $.model.open === 'agent' ? null : 'agent', openMethod: method }),
    PressedModelTrigger: ($, { method }) => {
      const controlled = $.props.modelSelectorOpen
      const open = controlled ?? $.model.open === 'model'
      const request = open ? StatusBarEvents.RequestedCloseModelSelector() : StatusBarEvents.RequestedOpenModelSelector()
      if (controlled !== undefined) {
        return $.emit(request)
      }
      return $.evolve({ open: open ? null : 'model', openMethod: method }).emit(request)
    },
    RequestedCloseAgentMenu: ($) => $.evolve({ open: (open) => (open === 'agent' ? null : open) }),
    RequestedCloseModelMenu: ($) => {
      const controlled = $.props.modelSelectorOpen
      if (controlled === false || (controlled === undefined && $.model.open !== 'model')) {
        return $.model
      }
      const request = StatusBarEvents.RequestedCloseModelSelector()
      return controlled === undefined
        ? $.evolve({ open: (open) => (open === 'model' ? null : open) }).emit(request)
        : $.emit(request)
    },
    PickedAgentMenuItem: ($, { value }) => {
      const option = (
        $.props.agentOptions ?? defaultAgentOptions()
      ).find((candidate) => agentValue(candidate) === value)
      return option === undefined ? $.model : $.emit(StatusBarEvents.PickedAgent({ option }))
    },
    PickedModelMenuItem: ($, { value }) => $.emit(StatusBarEvents.PickedModel({ model: value })),
    PickedEffortLevel: ($, { effort }) => $.emit(StatusBarEvents.PickedEffort({ effort })),
    RequestedOpenEffortLevels: ($) => $.emit(StatusBarEvents.RequestedOpenEffortSelector()),
    RequestedCloseEffortLevels: ($) => $.emit(StatusBarEvents.RequestedCloseEffortSelector()),
    ToggledFastModeToggle: ($, { next }) => $.emit(StatusBarEvents.ToggledFastMode({ next })),
  },
  view: (h, model) => {
    const {
      status,
      statusText,
      statusClassName,
      model: selectedModel,
      modelOptions,
      disabled = false,
      modelSelectorOpen,
      agent,
      provider,
      agentOptions,
      agentChangeable = false,
      effort,
      effortCapability,
      effortChangeable = false,
      effortSelectorOpen,
      fastMode,
      fastModeCapability,
      fastModeChangeable = false,
    } = h.props

    // Filter models based on agent and provider:
    // - Claude Code only supports Anthropic models
    // - Codelayer supports multiple providers, filter by selected provider
    const filteredModels = modelOptions ?? getModelOptionsForAgentProvider({ agent, provider })
    const availableAgentOptions = agentOptions ?? defaultAgentOptions()
    const selectedAgentOption = availableAgentOptions.find(
      (option) => option.agent === agent && option.provider === provider,
    )
    const agentMenuOpen = model.open === 'agent'
    const modelMenuOpen = modelSelectorOpen ?? model.open === 'model'
    const currentAgentValue = `${agent}:${provider ?? ''}`

    const agentTriggerId = h.id('agent-trigger')
    const agentMenuId = h.id('agent-menu')
    const modelTriggerId = h.id('model-trigger')
    const modelMenuId = h.id('model-menu')

    // The triggers are drawn beside the menus (the kit's `MenuTrigger`), because the menus share one parent element. Radix's Trigger asChild keeps its own `data-slot` over the Button's.
    const trigger = (input: {
      readonly triggerId: string
      readonly menuId: string
      readonly open: boolean
      readonly press: (method: typeof model.openMethod) => typeof StatusBarMessage.Type
      readonly label: string | undefined
    }) =>
      MenuTrigger(h, {
        element: Button(h, {
          variant: 'outline',
          size: 'sm',
          class: cn(
            'h-6 px-2 py-0 text-xs font-mono uppercase tracking-wider',
            'border-muted-foreground/20 transition-colors duration-200',
            disabled
              ? 'cursor-not-allowed opacity-50'
              : 'hover:border-muted-foreground/40 hover:text-primary hover:bg-primary/10',
          ),
        })
          .attr('id', input.triggerId)
          .onMount(StopTriggerKeyPropagation()),
        props: { open: input.open, popupId: input.menuId, disabled },
        onPress: ({ method }) => input.press(method),
      })
        .attrs({
          'data-slot': 'dropdown-menu-trigger',
          'data-state': input.open ? 'open' : 'closed',
          // MenuTrigger's own markers lapse while the menu is closed, so the kit cannot find the trigger to give focus back to; its `finalFocus` marker names it.
          'data-final-focus': input.menuId,
        })
        .children(input.label, !disabled && Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3 ml-1.5 opacity-50' }))

    const menuProps = (input: {
      readonly open: boolean
      readonly id: string
      readonly triggerId: string
    }) => ({
      open: input.open,
      id: input.id,
      triggerId: input.triggerId,
      openMethod: model.openMethod,
      openReason: 'trigger-press' as const,
      align: 'start' as const,
    })

    return h.div.class('flex flex-wrap items-center gap-2').children(
      // Status Badge
      h.span
        .class(cn('font-mono text-xs uppercase tracking-wider', statusClassName || STATUS_STYLES[status]))
        .children(statusText || STATUS_LABELS[status]),

      // Agent Selector Dropdown
      agent && agentChangeable
        ? trigger({
                triggerId: agentTriggerId,
            menuId: agentMenuId,
            open: agentMenuOpen,
            press: (method) => StatusBarMessage.PressedAgentTrigger({ method }),
            label: selectedAgentOption?.label ?? availableAgentOptions.find((option) => option.agent === agent)?.label,
          })
        : null,

      // Model Selector Dropdown - WUI Style
      trigger({
        triggerId: modelTriggerId,
        menuId: modelMenuId,
        open: modelMenuOpen,
        press: (method) => StatusBarMessage.PressedModelTrigger({ method }),
        label: modelLabel(selectedModel, filteredModels),
      }),

      // Effort Selector: only when capability is supported and a handler is provided
      effortCapability?.supported && effortChangeable
        ? EffortSelector(h, {
            props: {
              effort,
              levels: effortCapability.levels,
              selectorOpen: effortSelectorOpen,
              disabled,
            },
            onEmit: {
              Picked: ({ effort: next }) => StatusBarMessage.PickedEffortLevel({ effort: next }),
              RequestedOpenSelector: () => StatusBarMessage.RequestedOpenEffortLevels(),
              RequestedCloseSelector: () => StatusBarMessage.RequestedCloseEffortLevels(),
            },
          })
        : null,

      // Fast Mode Toggle: only when capability is supported and a handler is provided
      fastModeCapability?.supported && fastModeChangeable
        ? FastModeToggle(h, {
            props: { enabled: fastMode ?? false, disabled },
            onEmit: { Toggled: ({ next }) => StatusBarMessage.ToggledFastModeToggle({ next }) },
          })
        : null,

      agent && agentChangeable
        ? DropdownMenu(h, {
            key: 'agent-menu',
            props: {
              ...menuProps({ open: agentMenuOpen, id: agentMenuId, triggerId: agentTriggerId }),
              items: availableAgentOptions.map((option) => ({
                value: agentValue(option),
                label: option.label,
                checked: agentValue(option) === currentAgentValue,
              })),
            },
            onEmit: {
              RequestedOpen: () => undefined,
              RequestedClose: () => StatusBarMessage.RequestedCloseAgentMenu(),
              Picked: ({ value }) => StatusBarMessage.PickedAgentMenuItem({ value }),
            },
            view: (menu) =>
              DropdownMenuContent(h, menu, {
                class: 'min-w-[120px]',
                children: [
                  DropdownMenuRadioGroup(h, menu).children(
                    availableAgentOptions.map((option) =>
                      DropdownMenuRadioItem(h, menu, {
                        value: agentValue(option),
                        checked: agentValue(option) === currentAgentValue,
                        class: MENU_ITEM_CLASS,
                        children: [option.label],
                      }).key(agentValue(option)),
                    ),
                  ),
                ],
              }),
          })
        : null,

      DropdownMenu(h, {
        key: 'model-menu',
        props: {
          ...menuProps({ open: modelMenuOpen, id: modelMenuId, triggerId: modelTriggerId }),
          items: filteredModels.map((option) => ({
            value: option.value,
            label: option.label,
            checked: option.value === selectedModel,
          })),
        },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => StatusBarMessage.RequestedCloseModelMenu(),
          Picked: ({ value }) => StatusBarMessage.PickedModelMenuItem({ value }),
        },
        view: (menu) =>
          DropdownMenuContent(h, menu, {
            class: 'min-w-[120px]',
            children: [
              DropdownMenuRadioGroup(h, menu).children(
                filteredModels.map((option) =>
                  DropdownMenuRadioItem(h, menu, {
                    value: option.value,
                    checked: option.value === selectedModel,
                    class: MENU_ITEM_CLASS,
                    children: [option.label],
                  }).key(option.value),
                ),
              ),
            ],
          }),
      }),
    )
  },
})
