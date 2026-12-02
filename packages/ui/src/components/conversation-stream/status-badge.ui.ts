import type { Html } from '@effect/ui/html'

import { Badge } from '../badge.ui'
import { SyncGridAnimation } from '../sync-grid-animation.ui'
import type { ApprovalStatus } from './types'

export interface StatusBadgeProps {
  status?: ApprovalStatus | 'groupRunning' | 'interrupted'
}

// `StatusBadge(h, { status })`: only pending and the special states draw anything; the rest is `null`, a hole in the caller's children.
export const StatusBadge = <Msg>(h: Html.H<Msg>, input: StatusBadgeProps) => {
  switch (input.status) {
    case 'pending':
      return Badge(h, {
        variant: 'outline',
        class: 'text-[var(--terminal-warning)] border-[var(--terminal-warning)]/50 text-sm uppercase',
      }).children('NEEDS_APPROVAL')
    case 'groupRunning':
      return SyncGridAnimation(h, {
        variant: 'ring',
        synchronized: true,
        size: 'sm',
        class: 'shrink-0 text-[var(--terminal-success)]',
      })
    case 'interrupted':
      return Badge(h, {
        variant: 'outline',
        class: 'text-[var(--terminal-error)] border-[var(--terminal-error)]/50 text-sm uppercase',
      }).children('INTERRUPTED')
    // Hide badge for approved/denied/resolved - color is on tool name
    default:
      return null
  }
}
