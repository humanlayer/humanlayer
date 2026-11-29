import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SessionLabelBadge } from '../session-label-badge.ui'

const Label = Schema.Struct({ name: Schema.String, title: Schema.String })

export const SessionLabelBadgePairDemo = Html.component({
  name: 'SessionLabelBadgePairDemo',
  props: Schema.Struct({ labels: Schema.Array(Label) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('flex flex-wrap gap-2 p-8')
      .children(h.props.labels.map((label) => SessionLabelBadge(h, { label })?.key(label.name))),
})
