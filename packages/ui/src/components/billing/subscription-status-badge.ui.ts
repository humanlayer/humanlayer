import type { Html } from '@effect/ui/html'

import { Badge } from '../badge.ui'
import { STATUS_LABELS, STATUS_VARIANTS } from './subscription-status-badge'
import type { SubscriptionStatus } from './types'

export const SubscriptionStatusBadge = <Msg>(h: Html.H<Msg>, input: { readonly status: SubscriptionStatus }) =>
  Badge(h, { variant: STATUS_VARIANTS[input.status] }).children(STATUS_LABELS[input.status])
