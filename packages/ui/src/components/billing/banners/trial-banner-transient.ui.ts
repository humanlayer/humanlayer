import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Clock, X } from 'lucide'

import { Icon } from '../../../effect-ui/icon'
import { cn } from '../../../lib/utils'

// `onDismiss` is the message the dismiss button sends; the button shows only when it is given. `action` shows for admins only.
export const TrialBannerTransient = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly class?: string | undefined
    readonly daysLeft: number
    readonly isOrgAdmin: boolean
    readonly action?: C | undefined
    readonly onDismiss?: NoInfer<Msg> | undefined
  },
) => {
  const clampedDays = Math.max(0, Math.floor(input.daysLeft))
  const dayLabel = clampedDays === 1 ? 'day' : 'days'
  const nonAdminMessage = 'Contact your organization admin to manage billing before trial end.'

  return h.div
    .attr('role', 'alert')
    .class(cn('flex items-center justify-between gap-3 px-4 py-2 bg-muted/50 border-b border-border text-sm', input.class))
    .children(
      h.div
        .class('flex items-center gap-2 min-w-0')
        .children(
          Icon(h, 'Clock', Clock, { class: 'h-4 w-4 shrink-0 text-muted-foreground' }),
          h.span.class('font-medium shrink-0').children('Trial in progress'),
          h.span.class('text-muted-foreground shrink-0').children('·'),
          h.span
            .class('truncate')
            .children(
              input.isOrgAdmin ? `Your organization has ${clampedDays} ${dayLabel} left in trial.` : nonAdminMessage,
            ),
        ),
      h.div
        .class('flex items-center gap-2 shrink-0')
        .children(
          input.isOrgAdmin ? input.action : undefined,
          input.onDismiss === undefined
            ? null
            : h.button
                .attrs({ type: 'button', 'aria-label': 'Dismiss' })
                .class('p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors')
                .on('click', input.onDismiss)
                .children(Icon(h, 'X', X, { class: 'h-4 w-4' })),
        ),
    )
}
