import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { cn } from '../../lib/utils'
import {
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_OPTIONS,
  PERMISSION_MODES,
  type PermissionsModeNoBypass,
} from '../../constants/permission-modes'
import { Button } from '../button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../dropdown-menu.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger, TooltipSpanTrigger } from '../tooltip.ui'

export const PermissionModeButtonProps = Schema.Struct({
  // `'bypass'` is shown as `'default'`, so the button stays off while the bypass button owns that state.
  value: Schema.Literals(PERMISSION_MODES),
  disabled: Schema.optional(Schema.Boolean),
  showShortcut: Schema.optional(Schema.Boolean),
  disabledTooltip: Schema.optional(Schema.String),
  // The menu trigger's DOM id: the kit numbers triggers per draw, so a closure that runs twice would rename it.
  triggerId: Schema.optional(Schema.String),
})

export const PermissionModeButtonEvents = UiSchema.TaggedEnum({
  Picked: { mode: Schema.Literals(['default', 'accept_edits', 'auto']) },
})

const PermissionModeButtonMessage = UiSchema.TaggedEnum({
  RequestedOpenModeMenu: {},
  RequestedCloseModeMenu: {},
  PickedMode: { value: Schema.String },
})

const pickedMode = (value: string): PermissionsModeNoBypass | undefined =>
  PERMISSION_MODE_OPTIONS.find((option) => option.value === value)?.value

const ENABLED_CLASS = [
  'bg-[var(--terminal-warning)]/15',
  'text-[var(--terminal-warning)]',
  'border-[var(--terminal-warning)]/30',
  'hover:bg-[var(--terminal-warning)]/25',
  'hover:border-[var(--terminal-warning)]',
]

// Draw it as `PermissionModeButton(h, { props: { value, disabled?, showShortcut?, disabledTooltip? }, onEmit: { Picked: ({ mode }) => msg } })`.
export const PermissionModeButton = Html.component({
  name: 'PermissionModeButton',
  props: PermissionModeButtonProps,
  model: Schema.Struct({ menuOpen: Schema.Boolean }),
  message: PermissionModeButtonMessage,
  events: PermissionModeButtonEvents,
}).make({
  init: () => ({ menuOpen: false }),
  update: {
    RequestedOpenModeMenu: ($) => $.evolve({ menuOpen: true }),
    RequestedCloseModeMenu: ($) => $.evolve({ menuOpen: false }),
    PickedMode: ($, { value }) => {
      const mode = pickedMode(value)
      return mode === undefined ? $.model : $.emit(PermissionModeButtonEvents.Picked({ mode }))
    },
  },
  view: (h, model) => {
    const { value, disabled, showShortcut, disabledTooltip, triggerId = 'permission-mode-trigger' } = h.props
    const displayValue: PermissionsModeNoBypass = value === 'bypass' ? 'default' : value
    const enabled = displayValue !== 'default'
    const label = PERMISSION_MODE_LABELS[displayValue]
    const isDisabled = disabled === true

    return DropdownMenu(h, {
      props: {
        open: model.menuOpen,
        items: PERMISSION_MODE_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          checked: option.value === displayValue,
        })),
        align: 'end',
      },
      onEmit: {
        RequestedOpen: () => PermissionModeButtonMessage.RequestedOpenModeMenu(),
        RequestedClose: () => PermissionModeButtonMessage.RequestedCloseModeMenu(),
        Picked: ({ value: picked }) => PermissionModeButtonMessage.PickedMode({ value: picked }),
      },
      // The menu is drawn inside the tooltip's trigger, so the tooltip stays shut while the menu is open.
      view: (menu) =>
        Tooltip(h, {
          props: { open: model.menuOpen ? false : undefined },
          view: (tooltip) =>
            TooltipSpanTrigger(tooltip, h.span.class('inline-flex')).children(
              DropdownMenuContent(h, menu, {
                children: [
                  DropdownMenuRadioGroup(h, menu).children(
                    PERMISSION_MODE_OPTIONS.map((option) =>
                      Tooltip(h, {
                        key: option.value,
                        props: { side: 'right' },
                        view: (optionTooltip) =>
                          TooltipDivTrigger(
                            optionTooltip,
                            DropdownMenuRadioItem(h, menu, {
                              value: option.value,
                              checked: option.value === displayValue,
                              children: [h.span.class('font-medium').children(option.label)],
                            }),
                          ).children(TooltipContent(h, optionTooltip, { children: [option.description] })),
                      }),
                    ),
                  ),
                ],
              }),
              DropdownMenuTrigger(
                menu,
                Button(h, {
                  size: 'sm',
                  variant: 'ghost',
                  class: cn('h-7 px-2 min-w-[38px]', isDisabled && 'pointer-events-none', enabled && !isDisabled && ENABLED_CLASS),
                })
                  .disabled(isDisabled)
                  .attrs({ id: triggerId, 'aria-label': 'Permission mode' }),
                { disabled },
              ).children(h.div.class('w-4 h-4 text-base leading-none').children('⏵⏵')),
              TooltipContent(h, tooltip, {
                children: [
                  isDisabled
                    ? h.p.children(disabledTooltip ?? 'Permission mode unavailable')
                    : h.p
                        .class('flex items-center gap-1')
                        .children(
                          'Permission Mode: ',
                          label,
                          showShortcut ? KeyboardShortcut(h).children('⌥+A') : null,
                        ),
                ],
              }),
            ),
        }),
    })
  },
})
