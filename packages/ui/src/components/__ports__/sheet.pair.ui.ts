import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Button } from '../button.ui'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../sheet.ui'

export const SheetPairDemo = Html.component({
  name: 'SheetPairDemo',
  props: Schema.Struct({ side: Schema.optional(Schema.Literals(['top', 'right', 'bottom', 'left'])) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Sheet(h, {
      props: {},
      onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
      view: (sheet) =>
        h.div.class('p-4').children(
          SheetContent(h, sheet, {
            side: h.props.side,
            children: [
              SheetHeader(h).children(
                SheetTitle(h, sheet).children('Edit profile'),
                SheetDescription(h, sheet).children('Make changes to your profile here.'),
              ),
              SheetFooter(h).children(Button(h, { variant: 'outline' }).children('Cancel')),
            ],
          }),
          SheetTrigger(sheet, Button(h, { variant: 'outline' })).children('Open sheet'),
        ),
    }),
})
