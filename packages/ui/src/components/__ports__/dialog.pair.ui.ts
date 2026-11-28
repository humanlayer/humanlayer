import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Button } from '../button.ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../dialog.ui'

export const DialogPairDemo = Html.component({
  name: 'DialogPairDemo',
  props: Schema.Struct({ showCloseButton: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Dialog(h, {
      props: {},
      onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
      view: (dialog) =>
        h.div.class('p-4').children(
          DialogContent(h, dialog, {
            showCloseButton: h.props.showCloseButton,
            children: [
              DialogHeader(h).children(
                DialogTitle(h, dialog).children('Edit profile'),
                DialogDescription(h, dialog).children('Make changes to your profile here.'),
              ),
              DialogFooter(h).children(Button(h, { variant: 'outline' }).children('Cancel')),
            ],
          }),
          DialogTrigger(dialog, Button(h, { variant: 'outline' })).children('Open dialog'),
        ),
    }),
})
