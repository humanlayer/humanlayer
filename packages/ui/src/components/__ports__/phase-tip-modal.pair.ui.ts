import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { PhaseTipModal } from '../phase-tip-modal.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedAction: {} })

// The view function needs a parent for its messages. Each one changes nothing, as the React story's `fn()` callbacks do.
export const PhaseTipModalPairDemo = Html.component({
  name: 'PhaseTipModalPairDemo',
  props: Schema.Struct({ phase: Schema.String, open: Schema.Boolean }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedAction: ($) => $.model },
  view: (h) =>
    h.div.children(
      PhaseTipModal(h, {
        open: h.props.open,
        phase: h.props.phase,
        onOpenChange: () => DemoMessage.ClickedAction(),
        onClose: DemoMessage.ClickedAction(),
        onDontShowPhase: DemoMessage.ClickedAction(),
        onNeverShowTips: DemoMessage.ClickedAction(),
      }),
    ),
})
