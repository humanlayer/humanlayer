import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { TriangleAlert, X } from 'lucide'

import { Icon } from '../../../effect-ui/icon'
import { cn } from '../../../lib/utils'

// `onDismiss` is the message the dismiss button sends; the button shows only when it is given. `action` shows for admins only.
export const SubscriptionProblemBanner = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly class?: string | undefined
    readonly title: string
    readonly description: string
    readonly isOrgAdmin: boolean
    readonly action?: C | undefined
    readonly tone?: 'warning' | 'destructive' | undefined
    readonly onDismiss?: NoInfer<Msg> | undefined
  },
) => {
  const isDestructive = (input.tone ?? 'warning') === 'destructive'

  return h.div
    .attr('role', 'alert')
    .class(
      cn(
        'flex items-center justify-between gap-3 px-4 py-2 border-b text-sm',
        isDestructive
          ? 'bg-destructive/10 border-destructive/20 text-destructive'
          : 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-500',
        input.class,
      ),
    )
    .children(
      h.div
        .class('flex items-center gap-2 min-w-0')
        .children(
          Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4 shrink-0', size: 24 }),
          h.span.class('font-medium shrink-0').children(input.title),
          h.span.class('text-muted-foreground shrink-0').children('·'),
          h.span
            .class('truncate')
            .children(input.isOrgAdmin ? input.description : 'Contact your organization admin for billing recovery.'),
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
