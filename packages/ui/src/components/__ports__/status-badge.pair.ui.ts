import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { StatusBadge } from '../conversation-stream/status-badge.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const StatusBadgeDemo = Html.component({
  name: 'StatusBadgeDemo',
  props: Schema.Struct({ status: Schema.optional(Schema.String) }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => {
    const status = h.props.status
    return h.div.class('flex items-center gap-2 p-4').children(
      status === 'pending' || status === 'groupRunning' || status === 'interrupted' || status === 'approved'
        ? StatusBadge(h, { status })
        : null,
    )
  },
})
