import type { Html } from '@effect/ui/html'
import { X } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { NotificationKindIcon } from './NotificationRow.ui'
import type { NotificationRowKind } from './NotificationRow'

// `NotificationToast(h, { kind, headline, subject, moreCount, shortcut, onOpen, onShowAll, onClose })`: the three callbacks are the messages the buttons send.
export const NotificationToast = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly kind: NotificationRowKind
    readonly headline: string
    readonly subject: string
    readonly moreCount: number
    readonly shortcut: string
    readonly onOpen: Msg
    readonly onShowAll: Msg
    readonly onClose: Msg
  },
) =>
  h.div
    .attrs({ 'data-notification-kind': input.kind })
    .class(
      'flex w-[356px] items-start gap-2.5 border-l-2 border-l-[var(--terminal-accent)] bg-[color-mix(in_oklab,var(--terminal-accent)_16%,var(--terminal-bg))] py-2.5 pl-3 pr-1.5 font-mono text-foreground shadow-lg',
    )
    .children(
      h.span
        .class('flex h-4 w-3.5 shrink-0 items-center justify-center')
        .children(NotificationKindIcon(h, { kind: input.kind })),
      h.button
        .attrs({ type: 'button' })
        .class('min-w-0 flex-1 cursor-pointer text-left')
        .on('click', input.onOpen)
        .children(
          h.span.class('block truncate text-xs font-semibold').children(input.headline),
          h.span.class('block truncate text-[11.5px] text-muted-foreground').children(input.subject),
        ),
      h.span
        .class('flex shrink-0 flex-col items-end gap-1')
        .children(
          h.button
            .attrs({ type: 'button', 'aria-label': 'Dismiss notification' })
            .class('flex size-4 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground')
            .on('click', input.onClose)
            .children(Icon(h, 'X', X, { class: 'size-3' })),
          input.moreCount > 0
            ? h.button
                .attrs({ type: 'button' })
                .class('cursor-pointer pr-0.5 text-[10px] text-muted-foreground hover:text-foreground')
                .on('click', input.onShowAll)
                .children(`+${input.moreCount} more`)
            : KeyboardShortcut(h, { size: 'xs' }).children(input.shortcut),
        ),
    )
