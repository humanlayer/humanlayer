import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { ShieldOff } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const BypassButtonProps = Schema.Struct({
  enabled: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
  disabledTooltip: Schema.optional(Schema.String),
})

export const BypassButtonEvents = UiSchema.TaggedEnum({ Toggled: {} })

const BypassButtonMessage = UiSchema.TaggedEnum({ ClickedBypassButton: {} })

// Draw it as `BypassButton(h, { props: { enabled, disabled?, disabledTooltip? }, onEmit: { Toggled: () => msg } })`.
export const BypassButton = Html.component({
  name: 'BypassButton',
  props: BypassButtonProps,
  model: Schema.Struct({}),
  message: BypassButtonMessage,
  events: BypassButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedBypassButton: ($) => $.emit(BypassButtonEvents.Toggled()),
  },
  view: (h) => {
    const { enabled, disabled, disabledTooltip } = h.props
    const isDisabled = disabled === true
    return Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, {
            size: 'sm',
            variant: 'ghost',
            class: cn(
              'h-7 px-2',
              isDisabled && 'pointer-events-none',
              enabled && [
                'bg-[var(--terminal-error)]/15',
                'text-[var(--terminal-error)]',
                'border-[var(--terminal-error)]/40',
                'hover:bg-[var(--terminal-error)]/25',
                'hover:border-[var(--terminal-error)]',
              ],
            ),
          })
            .disabled(isDisabled)
            .attrs({ 'aria-label': 'Bypass permissions', 'aria-pressed': String(enabled) })
            .on('click', BypassButtonMessage.ClickedBypassButton()),
        ).children(
          Icon(h, 'ShieldOff', ShieldOff, { class: 'h-3.5 w-3.5' }),
          TooltipContent(h, tooltip, {
            children: [
              h.p
                .class('flex items-center gap-1')
                .children(
                  isDisabled
                    ? (disabledTooltip ?? 'Bypass permissions unavailable')
                    : [`${enabled ? 'Disable' : 'Enable'} bypass permissions `, KeyboardShortcut(h).children('⌥+Y')],
                ),
            ],
          }),
        ),
    })
  },
})
