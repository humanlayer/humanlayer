import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Split } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const ForkButtonProps = Schema.Struct({
  disabled: Schema.optional(Schema.Boolean),
})

export const ForkButtonEvents = UiSchema.TaggedEnum({ Forked: {} })

const ForkButtonMessage = UiSchema.TaggedEnum({ ClickedForkButton: {} })

// Draw it as `ForkButton(h, { props: { disabled? }, onEmit: { Forked: () => msg } })`.
export const ForkButton = Html.component({
  name: 'ForkButton',
  props: ForkButtonProps,
  model: Schema.Struct({}),
  message: ForkButtonMessage,
  events: ForkButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedForkButton: ($) => $.emit(ForkButtonEvents.Forked()),
  },
  view: (h) =>
    Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-2' })
            .on('click', ForkButtonMessage.ClickedForkButton())
            .disabled(h.props.disabled === true),
        ).children(
          Icon(h, 'Split', Split, { class: 'h-3.5 w-3.5' }),
          TooltipContent(h, tooltip, {
            children: [h.p.class('flex items-center gap-1').children('Fork session ', KeyboardShortcut(h).children('⌘+Y'))],
          }),
        ),
    }),
})
