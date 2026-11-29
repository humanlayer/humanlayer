import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { JsonArtifactView } from '../json-artifact/json-artifact-view.ui'

export const JsonArtifactViewPairDemo = Html.component({
  name: 'JsonArtifactViewPairDemo',
  props: Schema.Struct({
    content: Schema.String,
    kind: Schema.optional(Schema.Literals(['json', 'jsonl'])),
    query: Schema.optional(Schema.String),
    activeIndex: Schema.optional(Schema.Number),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    JsonArtifactView(h, {
      content: h.props.content,
      kind: h.props.kind,
      query: h.props.query,
      activeIndex: h.props.activeIndex,
    }) ?? h.text(''),
})
