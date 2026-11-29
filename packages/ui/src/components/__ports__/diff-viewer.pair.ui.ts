import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DiffViewer } from '../conversation-stream/diff-viewer.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const DiffViewerDemo = Html.component({
  name: 'DiffViewerDemo',
  props: Schema.Struct({
    oldContent: Schema.String,
    newContent: Schema.String,
    mode: Schema.Literals(['split', 'unified']),
    fileName: Schema.String,
    showFullFile: Schema.optional(Schema.Boolean),
    fileSnapshot: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => DiffViewer(h, { props: h.props }),
})
