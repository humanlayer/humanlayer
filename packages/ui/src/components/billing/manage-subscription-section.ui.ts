import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import type { BillingTier, SubscriptionStatus } from './types'

export function statusGuidance(status: SubscriptionStatus): string {
  switch (status) {
    case 'trialing':
      return 'Your trial is active. Open the billing portal to manage payment methods before trial end.'
    case 'active':
      return 'Your subscription is active and can be managed from the customer portal.'
    case 'past_due':
      return 'Payment is overdue. Open the billing portal to restore healthy status.'
    case 'unpaid':
      return 'Subscription is unpaid. Open the billing portal to recover access.'
    case 'canceled':
      return 'Subscription is canceled. Start checkout to create a new subscription.'
    case 'paused':
      return 'Subscription is paused. Open the billing portal to resume service.'
    case 'none':
      return 'No subscription is active yet. Start checkout to enroll billing.'
  }
}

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
