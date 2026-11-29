import type { Html } from '@effect/ui/html'
import { Check, Github, X } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import type {
  OpenPullRequestConnectBarProps,
  OpenPullRequestDeliveryBarProps,
} from './open-pull-request-bar'
import { LABELS } from './open-pull-request-bar'

// The callbacks are the messages their clicks send.
interface MessageProps<Msg> {
  readonly onOpen: Msg
  readonly onDismiss: Msg
}

export type OpenPullRequestBarInput<Msg> =
  | (Omit<OpenPullRequestDeliveryBarProps, 'onOpen' | 'onDismiss'> & MessageProps<Msg>)
  | (Omit<OpenPullRequestConnectBarProps, 'onOpen' | 'onDismiss'> & MessageProps<Msg>)

const ConnectGitHubMessage = <Msg>(h: Html.H<Msg>, input: { readonly demoted: boolean; readonly onOpen: Msg }) =>
  h.span
    .attr('data-testid', 'open-pull-request-bar-connect')
    .class('inline-flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-foreground')
    .children(
      Button(h, { size: 'xs', variant: input.demoted ? 'ghost' : 'default', class: 'h-6 shrink-0 px-2 text-[11px]' })
        .attr('data-testid', 'open-pull-request-bar-button')
        .on('click', input.onOpen)
        .children('Connect GitHub'),
      h.span.children('to create pull requests and manage them from HumanLayer'),
    )

// `OpenPullRequestBar(h, { kind, repoLabel, branch, demoted?, pending, sent, error?, onOpen: Msg, onDismiss: Msg })`; with `kind: 'connect'` there is no `pending`, `sent` or `error`.
export const OpenPullRequestBar = <Msg>(h: Html.H<Msg>, input: OpenPullRequestBarInput<Msg>) => {
  const { repoLabel, branch, demoted = false, onOpen, onDismiss } = input
  const delivery = input.kind === 'connect' ? undefined : input
  const connect = delivery === undefined
  const sent = delivery?.sent === true

  const action = () => {
    if (delivery === undefined) {
      return [
        ConnectGitHubMessage(h, { demoted, onOpen }),
        Button(h, { size: 'xs', variant: 'ghost', class: 'h-6 shrink-0 px-2 text-[11px] text-muted-foreground' })
          .attr('data-testid', 'open-pull-request-bar-later')
          .on('click', onDismiss)
          .children('Later'),
      ]
    }
    if (sent) {
      return [
        h.span
          .attrs({ role: 'status', 'data-testid': 'open-pull-request-bar-sent' })
          .class(
            'inline-flex items-center gap-1.5 border border-[var(--terminal-success)]/40 bg-[var(--terminal-success)]/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-[var(--terminal-success)]',
          )
          .children(Icon(h, 'Check', Check, { class: 'size-3 shrink-0' }), 'sent — waiting for the pull request'),
      ]
    }
    return [
      delivery.error
        ? h.span.attr('role', 'alert').class('text-xs text-destructive').children(delivery.error)
        : null,
      Button(h, { size: 'xs', variant: demoted ? 'ghost' : 'outline', class: 'h-6 shrink-0 px-2 text-[11px]' })
        .attr('data-testid', 'open-pull-request-bar-button')
        .disabled(delivery.pending)
        .on('click', onOpen)
        .children(delivery.pending ? 'Asking the agent…' : LABELS[delivery.kind]),
      Button(h, { size: 'icon', variant: 'ghost', class: 'size-6 shrink-0' })
        .attr('aria-label', `Dismiss the pull request prompt for ${branch}`)
        .on('click', onDismiss)
        .children(Icon(h, 'X', X, { class: 'size-3' })),
    ]
  }

  return h.div
    .attr('data-testid', 'open-pull-request-bar')
    .class(
      cn(
        '@container flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 font-mono',
        connect ? 'border-l-2 border-l-[var(--terminal-warning)] bg-[var(--terminal-warning)]/5' : 'bg-accent/5',
      ),
    )
    .children(
      connect && Icon(h, 'Github', Github, { class: 'size-3.5 shrink-0 text-[var(--terminal-warning)]' }),
      h.span
        .class(cn('min-w-0 text-xs text-muted-foreground', connect ? 'shrink-0' : 'flex-1 truncate'))
        .children(
          h.span.class('text-foreground').children(repoLabel),
          ' · ',
          h.span.class('text-foreground').children(branch),
          connect || sent ? null : ' has no pull request',
        ),
      action(),
    )
}
