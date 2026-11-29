import type { Html } from '@effect/ui/html'
import { Bell } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'

// `NotificationBellButton(h, { count, ringCount, class }).on('click', msg)`: the React `...buttonProps` become the caller's chain.
export const NotificationBellButton = <Msg>(
  h: Html.H<Msg>,
  input: { readonly count: number; readonly ringCount: number; readonly class?: string | undefined },
) => {
  const { count, ringCount } = input
  const label = count === 0 ? 'Notifications' : count === 1 ? '1 notification' : `${count} notifications`
  return Button(h, {
    type: 'button',
    variant: 'ghost',
    class: cn(
      'h-5 min-w-5 shrink-0 gap-1 px-1 has-[>svg]:px-1 text-muted-foreground',
      count > 0 && 'text-foreground',
      'data-[state=open]:bg-accent/15 data-[state=open]:text-[var(--terminal-accent)]',
      input.class,
    ),
  })
    .attr('aria-label', label)
    .children(
      Icon(h, 'Bell', Bell, { class: cn('size-3', ringCount > 0 && 'animate-bell-ring') }).key(String(ringCount)),
      count > 0 &&
        h.span
          .class('bg-[var(--terminal-accent)] px-1 text-[10px] font-semibold leading-4 text-background tabular-nums')
          .children(count > 99 ? '99+' : String(count)),
    )
}
