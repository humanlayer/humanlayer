import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MarkdownRenderer, MarkdownRendererProps } from '../markdown-renderer.ui'

const MarkdownRendererPairMessage = UiSchema.TaggedEnum({
  ClickedLineInRenderer: { lineNumber: Schema.Number },
})

// The parent of the renderer: it only draws it.
export const MarkdownRendererPairDemo = Html.component({
  name: 'MarkdownRendererPairDemo',
  props: MarkdownRendererProps,
  model: Schema.Struct({ clickedLine: Schema.Number }),
  message: MarkdownRendererPairMessage,
}).make({
  init: () => ({ clickedLine: 0 }),
  update: {
    ClickedLineInRenderer: ($, { lineNumber }) => $.evolve({ clickedLine: lineNumber }),
  },
  view: (h) =>
    MarkdownRenderer(h, {
      props: h.props,
      onEmit: { ClickedLine: ({ lineNumber }) => MarkdownRendererPairMessage.ClickedLineInRenderer({ lineNumber }) },
    }),
})
