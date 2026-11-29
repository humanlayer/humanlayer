import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Badge } from './badge.ui'
import { getLabelColor, type SessionLabel } from './session-label-badge'

// Draw it as `SessionLabelBadge(h, { label, class })`; it is `undefined` for a malformed label, as React rendered null.
export const SessionLabelBadge = <Msg>(
  h: Html.H<Msg>,
  input: { readonly label: SessionLabel; readonly class?: string | undefined },
) => {
  const { label } = input
  // Defensive: handle malformed label data
  if (!label || typeof label !== 'object') {
    console.warn('[SessionLabelBadge] Invalid label:', label)
    return undefined
  }

  const color = getLabelColor(label.name)
  const title = typeof label.title === 'string' ? label.title : String(label.name ?? 'unknown')

  return Badge(h, { variant: 'outline', class: cn('text-xs', input.class) })
    .style({
      borderColor: `color-mix(in srgb, ${color} 50%, transparent)`,
      backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
      color,
    })
    .children(title)
}
