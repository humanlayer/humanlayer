import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { SkipForward } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const AutoAdvanceButtonProps = Schema.Struct({
  enabled: Schema.Boolean,
  nextStepName: Schema.String,
})

export const AutoAdvanceButtonEvents = UiSchema.TaggedEnum({ Toggled: {} })

const AutoAdvanceButtonMessage = UiSchema.TaggedEnum({ ClickedAutoAdvanceButton: {} })

// Draw it as `AutoAdvanceButton(h, { props: { enabled, nextStepName }, onEmit: { Toggled: () => msg } })`.
export const AutoAdvanceButton = Html.component({
  name: 'AutoAdvanceButton',
  props: AutoAdvanceButtonProps,
  model: Schema.Struct({}),
  message: AutoAdvanceButtonMessage,
  events: AutoAdvanceButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedAutoAdvanceButton: ($) => $.emit(AutoAdvanceButtonEvents.Toggled()),
  },
  view: (h) => {
    const { enabled, nextStepName } = h.props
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
              enabled && [
                'bg-[var(--terminal-success)]/15',
                'text-[var(--terminal-success)]',
                'border-[var(--terminal-success)]/30',
                'hover:bg-[var(--terminal-success)]/25',
                'hover:border-[var(--terminal-success)]',
              ],
            ),
          }).on('click', AutoAdvanceButtonMessage.ClickedAutoAdvanceButton()),
        ).children(
          Icon(h, 'SkipForward', SkipForward, { class: 'h-3.5 w-3.5' }).attr('fill', 'currentColor'),
          TooltipContent(h, tooltip, {
            children: [
              h.p
                .class('flex items-center gap-1')
                .children(`Advance to ${nextStepName} when finished `, KeyboardShortcut(h).children('⌥+⇧+A')),
            ],
          }),
        ),
    })
  },
})
