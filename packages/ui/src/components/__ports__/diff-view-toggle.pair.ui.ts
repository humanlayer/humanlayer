import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DiffViewToggle } from '../conversation-stream/diff-view-toggle.ui'

const Message = UiSchema.TaggedEnum({ ClickedToggle: {} })

export const DiffViewToggleDemo = Html.component({
  name: 'DiffViewToggleDemo',
  props: Schema.Struct({ isSplitView: Schema.Boolean, unavailableTitle: Schema.optional(Schema.String) }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { ClickedToggle: ($) => $.model },
  view: (h) =>
    DiffViewToggle(h, {
      isSplitView: h.props.isSplitView,
      onToggle: Message.ClickedToggle(),
      unavailableTitle: h.props.unavailableTitle,
    }),
})
