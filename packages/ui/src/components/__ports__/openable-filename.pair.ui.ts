import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { OpenableFilename } from '../openable-filename.ui'

export const OpenableFilenamePairDemo = Html.component({
  name: 'OpenableFilenamePairDemo',
  props: Schema.Struct({
    path: Schema.String,
    displayPath: Schema.optional(Schema.String),
    shortcutKey: Schema.optional(Schema.String),
    class: Schema.optional(Schema.String),
    openable: Schema.Boolean,
  }),
  model: Schema.Struct({ opened: Schema.Array(Schema.String) }),
  message: Schema.Struct({ _tag: Schema.Literal('OpenedFile'), path: Schema.String }),
}).make({
  init: () => ({ opened: [] }),
  update: ($, message) => $.evolve({ opened: (opened) => [...opened, message.path] }),
  view: (h) => {
    const { path, displayPath, shortcutKey, openable } = h.props
    return h.div.class('p-4').children(
      OpenableFilename(h, {
        path,
        displayPath,
        shortcutKey,
        class: h.props.class,
        onOpen: openable ? (opened) => ({ _tag: 'OpenedFile' as const, path: opened }) : undefined,
      }),
    )
  },
})
