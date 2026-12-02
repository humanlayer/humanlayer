import type { Html } from '@effect/ui/html'
import { MessageCircle, MessageSquareDiff, Reply, ServerCrash, Users } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { getInitials } from '../../lib/comment-utils'
import { cn } from '../../lib/utils'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../avatar.ui'
import { renderSessionStatusIndicator, UnreadBullet } from '../sidebar/status-indicators.ui'

export type NotificationRowKind =
  | 'approval'
  | 'ready_for_input'
  | 'session_failed'
  | 'workspace_setup_failed'
  | 'prompt_invite'
  | 'artifact_comment'
  | 'thread_reply'
  | 'diff_comment'

const PERSON_ICON_CLASS = 'size-3.5 text-[var(--terminal-accent)]'

// `undefined` for the kinds React drew nothing for, as `renderSessionStatusIndicator` does.
export const NotificationKindIcon = <Msg>(h: Html.H<Msg>, input: { readonly kind: NotificationRowKind }) => {
  switch (input.kind) {
    case 'approval':
      return renderSessionStatusIndicator(h, 'needs_approval')
    case 'ready_for_input':
      return UnreadBullet(h)
    case 'session_failed':
      return renderSessionStatusIndicator(h, 'failed')
    case 'workspace_setup_failed':
      return Icon(h, 'ServerCrash', ServerCrash, { class: 'size-3.5 text-[var(--terminal-error)]', strokeWidth: 2 })
    case 'prompt_invite':
      return Icon(h, 'Users', Users, { class: PERSON_ICON_CLASS, strokeWidth: 2 })
    case 'artifact_comment':
      return Icon(h, 'MessageCircle', MessageCircle, { class: PERSON_ICON_CLASS, strokeWidth: 2 })
    case 'thread_reply':
      return Icon(h, 'Reply', Reply, { class: PERSON_ICON_CLASS, strokeWidth: 2 })
    case 'diff_comment':
      return Icon(h, 'MessageSquareDiff', MessageSquareDiff, { class: PERSON_ICON_CLASS, strokeWidth: 2 })
  }
}

// `onSelect` and `onHover` are the React props of the same names, as messages. The row's avatar is a headless child, keyed by the row's `id`.
export const NotificationRow = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly id: string
    readonly kind: NotificationRowKind
    readonly actorName: string | null
    readonly actorAvatarUrl: string | null
    readonly action: string
    readonly subject: string
    readonly taskName: string | null
    readonly detail: string | null
    readonly age: string
    readonly focused: boolean
    readonly onSelect: Msg
    readonly onHover: Msg
  },
) => {
  const { id, kind, actorName, actorAvatarUrl, action, subject, taskName, detail, age, focused } = input
  return h.button
    .attrs({
      type: 'button',
      id,
      role: 'option',
      tabindex: '-1',
      'aria-selected': String(focused),
      'data-notification-kind': kind,
    })
    .class(
      cn(
        'grid w-full cursor-pointer grid-cols-[14px_minmax(0,1fr)_auto] gap-x-2.5 gap-y-px border-l-2 border-l-transparent px-3 py-2 text-left outline-none',
        'transition-colors hover:bg-accent/5',
        focused && 'border-l-[var(--terminal-accent)] bg-accent/10',
      ),
    )
    .on('click', input.onSelect)
    .on('pointermove', input.onHover)
    .children(
      h.span.class('flex h-4 items-center justify-center').children(NotificationKindIcon(h, { kind })),
      h.span
        .class('flex min-w-0 items-center gap-1.5 text-xs')
        .children(
          actorName
            ? [
                Avatar(h, {
                  key: id,
                  props: { src: actorAvatarUrl ?? '' },
                  view: (avatar) =>
                    AvatarRoot(h, avatar, { class: 'size-4 shrink-0 rounded-none' }).children(
                      AvatarImage(h, avatar, { alt: actorName }),
                      AvatarFallback(h, avatar, { class: 'rounded-none text-[8px]' })?.children(
                        getInitials(actorName),
                      ),
                    ),
                }),
                h.span.class('truncate').children(h.span.class('font-semibold').children(actorName), ` ${action}`),
              ]
            : h.span.class('truncate font-semibold').children(action),
        ),
      h.span.class('flex h-4 items-center text-[10px] text-muted-foreground tabular-nums').children(age),
      h.span
        .class('col-start-2 col-end-4 flex min-w-0 text-[11.5px]')
        .children(
          h.span.class('min-w-0 max-w-full flex-none truncate').children(subject),
          taskName
            ? h.span.class('min-w-0 flex-1 basis-0 truncate pl-1.5 text-muted-foreground').children(`· ${taskName}`)
            : null,
        ),
      detail ? h.span.class('col-start-2 col-end-4 truncate text-[11px] text-muted-foreground').children(detail) : null,
    )
}
