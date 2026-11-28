import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Button } from '../button.ui'
import { Popover, PopoverContent, PopoverTrigger } from '../popover.ui'

export const PopoverPairDemo = Html.component({
  name: 'PopoverPairDemo',
  props: Schema.Struct({
    defaultOpen: Schema.optional(Schema.Boolean),
    align: Schema.optional(Schema.Literals(['start', 'center', 'end'])),
    side: Schema.optional(Schema.Literals(['top', 'bottom', 'left', 'right'])),
    wide: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Popover(h, {
      props: { defaultOpen: h.props.defaultOpen, align: h.props.align, side: h.props.side, sideOffset: 4 },
      onEmit: { ChangedOpen: () => undefined },
      view: (popover) =>
        h.div.class('p-40').children(
          PopoverContent(h, popover, {
            class: h.props.wide === true ? 'w-96' : undefined,
            children: [h.p.class('text-sm').children('Set the dimensions for the layer.')],
          }),
          PopoverTrigger(popover, Button(h, { variant: 'outline' })).children('Open popover'),
        ),
    }),
})
