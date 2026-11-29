import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { NotificationBellButton } from '../notifications/NotificationBellButton.ui'

const Message = UiSchema.TaggedEnum({ ClickedBell: {} })

export const NotificationBellButtonDemo = Html.component({
  name: 'NotificationBellButtonDemo',
  props: Schema.Struct({ count: Schema.Number, ringCount: Schema.Number }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { ClickedBell: ($) => $.model },
  view: (h) =>
    NotificationBellButton(h, { count: h.props.count, ringCount: h.props.ringCount }).on(
      'click',
      Message.ClickedBell(),
    ),
})
