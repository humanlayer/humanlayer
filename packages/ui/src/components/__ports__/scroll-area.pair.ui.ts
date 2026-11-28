import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ScrollArea } from '../scroll-area.ui'

export const SCROLL_AREA_PAIR_LINES = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of the scroll area`)

export const ScrollAreaPairDemo = Html.component({
  name: 'ScrollAreaPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex items-start gap-6 p-4').children(
      ScrollArea(h, {
        key: 'long',
        class: 'h-40 w-64 rounded-md border',
        children: [
          h.div.class('p-4').children(
            h.h4.class('mb-2 text-sm font-medium').children('Lines'),
            SCROLL_AREA_PAIR_LINES.map((line) => h.div.class('text-sm').children(line)),
          ),
        ],
      }),
      ScrollArea(h, {
        key: 'short',
        class: 'h-40 w-64 rounded-md border',
        children: [h.div.class('w-full p-4 text-sm').children('Short content that does not overflow.')],
      }),
    ),
})
