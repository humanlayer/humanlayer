import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ResetReviewDialog } from '../diff-review/reset-review-dialog.ui'

const ResetReviewDialogPairMessage = UiSchema.TaggedEnum({
  ConfirmedReset: {},
  RequestedCloseResetDialog: {},
})

export const ResetReviewDialogPairDemo = Html.component({
  name: 'ResetReviewDialogPairDemo',
  props: Schema.Struct({ open: Schema.Boolean }),
  model: Schema.Struct({ open: Schema.Boolean, confirmed: Schema.Boolean }),
  message: ResetReviewDialogPairMessage,
}).make({
  init: ({ props }) => ({ open: props.open, confirmed: false }),
  update: {
    ConfirmedReset: ($) => $.evolve({ confirmed: true }),
    RequestedCloseResetDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, model) =>
    ResetReviewDialog(h, {
      props: { open: model.open },
      onEmit: {
        Confirmed: () => ResetReviewDialogPairMessage.ConfirmedReset(),
        RequestedClose: () => ResetReviewDialogPairMessage.RequestedCloseResetDialog(),
      },
    }),
})
