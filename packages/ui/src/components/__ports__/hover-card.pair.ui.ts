import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { HoverCard, HoverCardContent, HoverCardTrigger } from '../hover-card.ui'

export const HoverCardPairDemo = Html.component({
  name: 'HoverCardPairDemo',
  props: Schema.Struct({
    defaultOpen: Schema.optional(Schema.Boolean),
    side: Schema.optional(Schema.Literals(['top', 'bottom', 'left', 'right'])),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    HoverCard(h, {
      props: { defaultOpen: h.props.defaultOpen, side: h.props.side, sideOffset: 4 },
      onEmit: { ChangedOpen: () => undefined },
      view: (hoverCard) =>
        h.div.class('p-40').children(
          HoverCardContent(h, hoverCard, {
            children: [h.p.class('text-sm').children('The React Framework, created and maintained by @vercel.')],
          }),
          HoverCardTrigger(hoverCard, h.a.attr('href', '#').class('underline')).children('@nextjs'),
        ),
    }),
})
