import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Button } from '../button.ui'
import { TrialBannerTransient } from '../billing/banners/trial-banner-transient.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedDismiss: {} })

export const TrialBannerTransientPairDemo = Html.component({
  name: 'TrialBannerTransientPairDemo',
  props: Schema.Struct({ isOrgAdmin: Schema.Boolean, daysLeft: Schema.Number, dismissible: Schema.Boolean }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedDismiss: ($) => $.model },
  view: (h) =>
    TrialBannerTransient(h, {
      daysLeft: h.props.daysLeft,
      isOrgAdmin: h.props.isOrgAdmin,
      action: [Button(h, { size: 'xs', variant: 'secondary' }).children('Add Payment Method')],
      onDismiss: h.props.dismissible ? DemoMessage.ClickedDismiss() : undefined,
    }),
})
