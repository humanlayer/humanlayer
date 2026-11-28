import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Separator } from '../separator.ui'

export const SeparatorPairDemo = Html.component({
  name: 'SeparatorPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex w-64 flex-col gap-4 p-4').children(
    h.div.children('Above', Separator(h).class('my-2'), 'Below'),
    h.div.class('flex h-6 items-center gap-2').children('Left', Separator(h, { orientation: 'vertical' }), 'Right'),
    Separator(h, { decorative: false, class: 'bg-accent' }),
    Separator(h, { orientation: 'vertical', decorative: false, class: 'h-8' }),),
})
