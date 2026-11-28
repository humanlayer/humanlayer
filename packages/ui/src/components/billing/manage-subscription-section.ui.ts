import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { statusGuidance } from './manage-subscription-section'
import type { BillingTier, SubscriptionStatus } from './types'

export const ManageSubscriptionSection = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly subscriptionStatus: SubscriptionStatus
    readonly tier: BillingTier | null
    readonly children: C
  },
) => {
  const guidance =
    input.tier === 'starter'
      ? 'Your team is on Starter. Upgrade to Pro when you are ready to add a fourth active member; Stripe will show the exact charge before payment.'
      : statusGuidance(input.subscriptionStatus)

  return h.section
    .class('space-y-3')
    .children(
      h.div.children(
        h.h3.class('text-sm font-medium').children('Manage Subscription'),
        h.p.class('text-sm text-muted-foreground').children(guidance),
      ),
      h.div.class('flex flex-wrap gap-2').children(input.children),
    )
}
