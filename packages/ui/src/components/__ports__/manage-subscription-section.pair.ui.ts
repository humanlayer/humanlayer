import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ManageSubscriptionSection } from '../billing/manage-subscription-section.ui'
import { Button } from '../button.ui'

export const ManageSubscriptionSectionPairDemo = Html.component({
  name: 'ManageSubscriptionSectionPairDemo',
  props: Schema.Struct({
    subscriptionStatus: Schema.Literals(['trialing', 'active', 'past_due', 'unpaid', 'canceled', 'paused', 'none']),
    starter: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('w-[520px] rounded border border-border p-4 bg-card').children(
      ManageSubscriptionSection(h, {
        subscriptionStatus: h.props.subscriptionStatus,
        tier: h.props.starter ? 'starter' : null,
        children: [
          Button(h, { size: 'sm', variant: 'secondary' }).children('Open Portal'),
          Button(h, { size: 'sm', variant: 'outline' }).children('Contact support'),
        ],
      }),
    ),
})
