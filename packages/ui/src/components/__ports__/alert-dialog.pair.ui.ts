import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../alert-dialog.ui'
import { Button } from '../button.ui'

export const AlertDialogPairDemo = Html.component({
  name: 'AlertDialogPairDemo',
  props: Schema.Struct({ defaultOpen: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    AlertDialog(h, {
      props: { defaultOpen: h.props.defaultOpen },
      view: (alertDialog) =>
        h.div.class('p-4').children(
          AlertDialogContent(h, alertDialog, {
            children: [
              AlertDialogHeader(h).children(
                AlertDialogTitle(h, alertDialog).children('Are you absolutely sure?'),
                AlertDialogDescription(h, alertDialog).children(
                  'This action cannot be undone. This will permanently delete the draft.',
                ),
              ),
              AlertDialogFooter(h).children(
                AlertDialogCancel(h, alertDialog).children('Cancel'),
                AlertDialogAction(h, alertDialog).children('Continue'),
              ),
            ],
          }),
          AlertDialogTrigger(alertDialog, Button(h, { variant: 'outline' })).children('Delete draft'),
        ),
    }),
})
