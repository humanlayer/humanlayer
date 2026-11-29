import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { RawArtifactView } from '../../artifact-viewer-v2/viewer/RawArtifactView.ui'

const SearchMatch = Schema.Struct({ line: Schema.Number, occurrence: Schema.Number, charIndex: Schema.Number })

export const RawArtifactViewPairDemo = Html.component({
  name: 'RawArtifactViewPairDemo',
  props: Schema.Struct({
    content: Schema.String,
    fileName: Schema.optional(Schema.String),
    class: Schema.optional(Schema.String),
    searchQuery: Schema.optional(Schema.String),
    searchCurrentMatch: Schema.optional(Schema.NullOr(SearchMatch)),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    RawArtifactView(h, {
      content: h.props.content,
      fileName: h.props.fileName,
      class: h.props.class,
      searchQuery: h.props.searchQuery,
      searchCurrentMatch: h.props.searchCurrentMatch,
    }),
})
