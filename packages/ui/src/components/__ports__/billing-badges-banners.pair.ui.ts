import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { PastDueBanner } from '../billing/banners/past-due-banner.ui'
import { TrialEndedBanner } from '../billing/banners/trial-ended-banner.ui'
import { TrialFooterBadge } from '../billing/banners/trial-footer-badge.ui'
import { SubscriptionStatusBadge } from '../billing/subscription-status-badge.ui'
import { Button } from '../button.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedDismiss: {} })

const STATUSES = ['trialing', 'active', 'past_due', 'paused', 'canceled', 'unpaid', 'none'] as const
const DAYS_LEFT = [0, 1, 5, -3, 1.7]

export const BillingBadgesPairDemo = Html.component({
  name: 'BillingBadgesPairDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedDismiss: ($) => $.model },
  view: (h) =>
    h.div
      .class('flex flex-col gap-3 p-4')
      .children(
        h.div
          .class('flex items-center gap-2')
          .children(STATUSES.map((status) => SubscriptionStatusBadge(h, { status }).key(status))),
        h.div
          .class('flex items-center gap-2')
          .children(DAYS_LEFT.map((daysLeft) => TrialFooterBadge(h, { daysLeft }).key(String(daysLeft)))),
      ),
})

export const BillingBannersPairDemo = Html.component({
  name: 'BillingBannersPairDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedDismiss: ($) => $.model },
  view: (h) =>
    h.div
      .class('flex flex-col gap-3')
      .children(
        PastDueBanner(h, {
          isOrgAdmin: true,
          action: [Button(h, { size: 'xs', variant: 'secondary' }).children('Update Billing')],
          onDismiss: DemoMessage.ClickedDismiss(),
        }).key('past-due-admin'),
        PastDueBanner(h, { isOrgAdmin: false, class: 'rounded-md' }).key('past-due-member'),
        TrialEndedBanner(h, {
          isOrgAdmin: true,
          action: [Button(h, { size: 'xs', variant: 'secondary' }).children('Set up billing')],
        }).key('trial-ended-admin'),
        TrialEndedBanner(h, { isOrgAdmin: false, onDismiss: DemoMessage.ClickedDismiss() }).key('trial-ended-member'),
      ),
})
