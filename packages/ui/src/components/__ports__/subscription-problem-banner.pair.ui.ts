import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Button } from '../button.ui'
import { SubscriptionProblemBanner } from '../billing/banners/subscription-problem-banner.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedDismiss: {} })

export const SubscriptionProblemBannerPairDemo = Html.component({
  name: 'SubscriptionProblemBannerPairDemo',
  props: Schema.Struct({
    isOrgAdmin: Schema.Boolean,
    tone: Schema.optional(Schema.Literals(['warning', 'destructive'])),
    dismissible: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedDismiss: ($) => $.model },
  view: (h) =>
    SubscriptionProblemBanner(h, {
      title: 'Billing attention needed',
      description: 'Please review billing details before access is impacted.',
      isOrgAdmin: h.props.isOrgAdmin,
      tone: h.props.tone,
      action: [Button(h, { size: 'xs', variant: 'secondary' }).children('Update Billing')],
      onDismiss: h.props.dismissible ? DemoMessage.ClickedDismiss() : undefined,
    }),
})
