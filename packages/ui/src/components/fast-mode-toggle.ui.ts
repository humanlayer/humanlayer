import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Zap } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Toggle } from './toggle.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.ui'

export const FastModeToggleProps = Schema.Struct({
  enabled: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
  className: Schema.optional(Schema.String),
})

export const FastModeToggleEvents = UiSchema.TaggedEnum({ Toggled: { next: Schema.Boolean } })

const FastModeToggleMessage = UiSchema.TaggedEnum({
  ToggledFastMode: { next: Schema.Boolean },
  PressedEnter: {},
})

export const FastModeToggle = Html.component({
  name: 'FastModeToggle',
  props: FastModeToggleProps,
  model: Schema.Struct({}),
  message: FastModeToggleMessage,
  events: FastModeToggleEvents,
}).make({
  init: () => ({}),
  update: {
    ToggledFastMode: ($, { next }) => $.emit(FastModeToggleEvents.Toggled({ next })),
    PressedEnter: ($) =>
      $.props.disabled === true ? $.model : $.emit(FastModeToggleEvents.Toggled({ next: !$.props.enabled })),
  },
  view: (h) => {
    const { enabled, disabled, className } = h.props
    const lit = enabled && disabled !== true
    const label = `Fast Mode: ${enabled ? 'Enabled' : 'Disabled'}`
    return Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Toggle(h, {
            variant: 'outline',
            size: 'sm',
            pressed: enabled,
            disabled,
            onPressedChange: (next) => FastModeToggleMessage.ToggledFastMode({ next }),
            class: cn(
              'h-6 px-2 py-0 text-xs font-mono uppercase tracking-wider',
              lit && [
                'bg-[var(--terminal-warning)]/15',
                'text-[var(--terminal-warning)]',
                'border-[var(--terminal-warning)]/30',
                'hover:bg-[var(--terminal-warning)]/25',
                'hover:text-[var(--terminal-warning)]',
                'hover:border-[var(--terminal-warning)]',
                'data-[state=on]:bg-[var(--terminal-warning)]/15',
                'data-[state=on]:text-[var(--terminal-warning)]',
              ],
              className,
            ),
          })
            .attr('aria-label', label)
            .on('keydown', ({ key }) => (key === 'Enter' ? FastModeToggleMessage.PressedEnter() : undefined), {
              preventDefault: true,
            }),
        ).children(
          Icon(h, 'Zap', Zap, { class: cn('h-3 w-3', lit && 'fill-current') }),
          TooltipContent(h, tooltip, { children: [label] }),
        ),
    })
  },
})
