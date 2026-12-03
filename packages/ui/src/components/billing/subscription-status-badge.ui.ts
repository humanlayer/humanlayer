import type { Html } from '@effect/ui/html'

import { Badge } from '../badge.ui'
import type { SubscriptionStatus } from './types'

export const STATUS_VARIANTS: Record<SubscriptionStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  trialing: 'secondary',
  active: 'default',
  past_due: 'destructive',
  paused: 'outline',
  canceled: 'outline',
  unpaid: 'destructive',
  none: 'outline',
}

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: 'Trialing',
  active: 'Active',
  past_due: 'Past Due',
  paused: 'Paused',
  canceled: 'Canceled',
  unpaid: 'Unpaid',
  none: 'None',
}

export const SubscriptionStatusBadge = <Msg>(h: Html.H<Msg>, input: { readonly status: SubscriptionStatus }) =>
  Badge(h, { variant: STATUS_VARIANTS[input.status] }).children(STATUS_LABELS[input.status])
