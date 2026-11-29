import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { SubscriptionProblemBanner } from './subscription-problem-banner.ui'

export const TrialEndedBanner = <Msg, C extends View.Children<Msg>>(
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
    title: 'Trial ended',
    description: 'Your organization needs billing setup to continue full access.',
    isOrgAdmin: input.isOrgAdmin,
    action: input.action,
    tone: 'destructive',
    onDismiss: input.onDismiss,
  })
