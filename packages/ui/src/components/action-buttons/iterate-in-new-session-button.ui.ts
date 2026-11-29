import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { RotateCw } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const IterateInNewSessionButtonProps = Schema.Struct({
  isNarrow: Schema.Boolean,
  // Collapse to a bare icon, only for very tight widths where even the short label does not fit.
  isIconOnly: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  shortcut: Schema.optional(Schema.String),
  className: Schema.optional(Schema.String),
})

export const IterateInNewSessionButtonEvents = UiSchema.TaggedEnum({ IteratedInNewSession: {} })

const IterateInNewSessionButtonMessage = UiSchema.TaggedEnum({ ClickedIterateInNewSessionButton: {} })

// Draw it as `IterateInNewSessionButton(h, { props: { isNarrow, isIconOnly?, disabled?, shortcut?, className? }, onEmit: { IteratedInNewSession: () => msg } })`.
export const IterateInNewSessionButton = Html.component({
  name: 'IterateInNewSessionButton',
  props: IterateInNewSessionButtonProps,
  model: Schema.Struct({}),
  message: IterateInNewSessionButtonMessage,
  events: IterateInNewSessionButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedIterateInNewSessionButton: ($) => $.emit(IterateInNewSessionButtonEvents.IteratedInNewSession()),
  },
  view: (h) => {
    const { isNarrow, disabled, className } = h.props
    const isIconOnly = h.props.isIconOnly ?? false
    const shortcut = h.props.shortcut ?? '⌥+ENTER'
    const base = Button(h, {
      variant: 'outline',
      size: 'sm',
      class: cn('h-auto min-h-[26px] py-0.5 px-2 text-xs', className),
    })
      .disabled(disabled === true)
      .on('click', IterateInNewSessionButtonMessage.ClickedIterateInNewSessionButton())
    const content = [
      Icon(h, 'RotateCw', RotateCw, { class: isIconOnly ? 'h-3.5 w-3.5' : 'h-3 w-3 mr-1' }),
      isIconOnly ? null : h.span.children(isNarrow ? 'New Session' : 'Continue in New Session'),
      !isNarrow && !isIconOnly ? KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(shortcut) : null,
    ]

    if (!isNarrow && !isIconOnly) {
      return base.children(content)
    }

    return Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(tooltip, base).children(
          content,
          TooltipContent(h, tooltip, {
            children: [
              h.p
                .class('flex items-center gap-1')
                .children('Continue in New Session ', KeyboardShortcut(h).children(shortcut)),
            ],
          }),
        ),
    })
  },
})
