import type { Html } from '@effect/ui/html'

import { Badge } from '../../badge.ui'

export const TrialFooterBadge = <Msg>(h: Html.H<Msg>, input: { readonly daysLeft: number }) => {
  const clampedDays = Math.max(0, Math.floor(input.daysLeft))
  const label = clampedDays === 1 ? 'day' : 'days'
  const isUrgent = clampedDays === 0

  return Badge(h, { variant: isUrgent ? 'destructive' : 'secondary' }).children(
    'Trial · ',
    String(clampedDays),
    ' ',
    label,
    ' left',
  )
}
