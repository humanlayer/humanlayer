import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { ArtifactRaw } from '../artifact-raw.ui'
import type { CommentedLineAuthor } from '../commented-line.ui'

const ArtifactRawDemoMessage = UiSchema.TaggedEnum({ ClickedLine: { line: Schema.Number } })

const SearchMatch = Schema.Struct({ line: Schema.Number, occurrence: Schema.Number, charIndex: Schema.Number })

export const ArtifactRawPairDemo = Html.component({
  name: 'ArtifactRawPairDemo',
  props: Schema.Struct({
    content: Schema.String,
    fileName: Schema.optional(Schema.String),
    class: Schema.optional(Schema.String),
    commentedLines: Schema.optional(opaque<Map<number, Array<CommentedLineAuthor>>>()),
    showCommentBadges: Schema.optional(Schema.Boolean),
    searchQuery: Schema.optional(Schema.String),
    searchCurrentMatch: Schema.optional(Schema.NullOr(SearchMatch)),
  }),
  model: Schema.Struct({ clickedLine: Schema.Number }),
  message: ArtifactRawDemoMessage,
}).make({
  init: () => ({ clickedLine: 0 }),
  update: { ClickedLine: ($, { line }) => $.evolve({ clickedLine: line }) },
  view: (h) =>
    ArtifactRaw(h, {
      content: h.props.content,
      fileName: h.props.fileName,
      class: h.props.class,
      commentedLines: h.props.commentedLines,
      showCommentBadges: h.props.showCommentBadges,
      searchQuery: h.props.searchQuery,
      searchCurrentMatch: h.props.searchCurrentMatch,
      onLineClick: (line) => ArtifactRawDemoMessage.ClickedLine({ line }),
    }),
})
