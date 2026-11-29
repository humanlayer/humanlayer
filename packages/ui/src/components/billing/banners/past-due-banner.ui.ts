import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { SubscriptionProblemBanner } from './subscription-problem-banner.ui'

export const PastDueBanner = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly class?: string | undefined
    readonly isOrgAdmin: boolean
    readonly action?: C | undefined
    readonly onDismiss?: NoInfer<Msg> | undefined
  },
) =>
  SubscriptionProblemBanner(h, {
    class: input.class,
    title: 'Payment overdue',
    description: 'Recent payment attempts failed. Update billing details to avoid blocked writes.',
    isOrgAdmin: input.isOrgAdmin,
    action: input.action,
    tone: 'destructive',
    onDismiss: input.onDismiss,
  })
