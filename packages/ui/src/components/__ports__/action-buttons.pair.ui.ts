import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { InterruptAndSendButton } from '../action-buttons/interrupt-and-send-button.ui'
import { InterruptButton } from '../action-buttons/interrupt-button.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedInterrupt: {}, ClickedInterruptAndSend: {} })

// The two view-function buttons need a parent to hold their click messages.
export const InterruptButtonsDemo = Html.component({
  name: 'InterruptButtonsDemo',
  props: Schema.Struct({ isNarrow: Schema.Boolean, disabled: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedInterrupt: ($) => $.model,
    ClickedInterruptAndSend: ($) => $.model,
  },
  view: (h) =>
    h.div
      .class('flex items-center gap-3')
      .children(
        InterruptButton(h, {
          isNarrow: h.props.isNarrow,
          disabled: h.props.disabled,
          onInterrupt: DemoMessage.ClickedInterrupt(),
        }),
        InterruptAndSendButton(h, {
          isNarrow: h.props.isNarrow,
          disabled: h.props.disabled,
          onInterruptAndSend: DemoMessage.ClickedInterruptAndSend(),
        }),
      ),
})
