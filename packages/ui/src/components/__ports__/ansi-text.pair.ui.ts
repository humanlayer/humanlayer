import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { AnsiText } from '../../lib/ansi-parser.ui'

export const ANSI_SAMPLE = 'plain \u001b[31mred\u001b[0m then \u001b[1;92mbright green\u001b[0m\n\u001b[34mblue\u001b[39m trailing'

export const AnsiTextPairDemo = Html.component({
  name: 'AnsiTextPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.pre.class('p-4 font-mono text-sm whitespace-pre-wrap').children(AnsiText(h, { content: ANSI_SAMPLE })),
})
