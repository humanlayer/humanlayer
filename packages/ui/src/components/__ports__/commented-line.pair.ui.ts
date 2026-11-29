import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CommentedLine } from '../commented-line.ui'

const Author = Schema.Struct({
  userId: Schema.String,
  displayName: Schema.optional(Schema.String),
  avatarUrl: Schema.optional(Schema.String),
})

export const CommentedLinePairDemo = Html.component({
  name: 'CommentedLinePairDemo',
  props: Schema.Struct({
    authors: Schema.Array(Author),
    text: Schema.String,
    variant: Schema.optional(Schema.Literals(['line', 'block'])),
    multiline: Schema.optional(Schema.Boolean),
    showBadge: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ clicks: Schema.Number }),
  message: UiSchema.TaggedEnum({ ClickedLine: {} }),
}).make({
  init: () => ({ clicks: 0 }),
  update: { ClickedLine: ($) => $.evolve({ clicks: (clicks) => clicks + 1 }) },
  view: (h) =>
    h.div.class('w-full max-w-2xl font-mono text-sm').children(
      CommentedLine(h, {
        commentAuthors: h.props.authors,
        variant: h.props.variant,
        multiline: h.props.multiline,
        showBadge: h.props.showBadge,
        onClick: { _tag: 'ClickedLine' },
        children: [
          h.props.variant === 'block'
            ? h.p.class('px-4').children(h.props.text)
            : h.span.class('px-4 block').children(h.props.text),
        ],
      }),
    ),
})
