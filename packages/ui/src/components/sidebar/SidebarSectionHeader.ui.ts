import type { Html } from '@effect/ui/html'
import {
  ArrowRight,
  Circle,
  Clock,
  FolderKanban,
  FolderTree,
  List,
  MessageCircleQuestionMark,
  TriangleAlert,
} from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { SyncGridAnimation } from '../sync-grid-animation.ui'
import { UnreadBullet } from './status-indicators.ui'

export type SidebarSectionIcon =
  | 'drafts'
  | 'tasks'
  | 'projects'
  | 'standalone'
  | 'unread'
  | 'running'
  | 'interrupt_requested'
  | 'needs_approval'
  | 'failed'
  | 'lost'
  | 'has_next_step'
  | 'pending'
  | 'idle'
  | 'recent'

const SectionIcon = <Msg>(h: Html.H<Msg>, icon: SidebarSectionIcon) => {
  switch (icon) {
    case 'drafts':
    case 'standalone':
      return Icon(h, 'List', List, { class: 'h-3 w-3 text-muted-foreground', strokeWidth: 1.5 })
    case 'tasks':
      return Icon(h, 'FolderKanban', FolderKanban, { class: 'h-3 w-3 text-muted-foreground', strokeWidth: 1.5 })
    case 'projects':
      return Icon(h, 'FolderTree', FolderTree, { class: 'h-3 w-3 text-muted-foreground', strokeWidth: 1.5 })
    case 'unread':
      return UnreadBullet(h)
    case 'running':
      return SyncGridAnimation(h, {
        variant: 'ring',
        synchronized: true,
        size: 'sm',
        class: 'text-[var(--terminal-success)]',
      })
    case 'interrupt_requested':
      return SyncGridAnimation(h, {
        variant: 'ring',
        synchronized: true,
        size: 'sm',
        class: 'text-[var(--terminal-warning)]',
      })
    case 'needs_approval':
      return Icon(h, 'MessageCircleQuestionMark', MessageCircleQuestionMark, {
        class: 'h-3 w-3 animate-pulse-warning text-[var(--terminal-warning)]',
        strokeWidth: 2,
      })
    case 'failed':
      return Icon(h, 'TriangleAlert', TriangleAlert, {
        class: 'h-3 w-3 animate-pulse-error text-[var(--terminal-error)]',
        strokeWidth: 2,
      })
    case 'lost':
      return Icon(h, 'TriangleAlert', TriangleAlert, {
        class: 'h-3 w-3 text-[var(--terminal-warning)]',
        strokeWidth: 2,
      })
    case 'has_next_step':
      return Icon(h, 'ArrowRight', ArrowRight, {
        class: 'h-3 w-3 animate-pulse-success text-[var(--terminal-success)]',
        strokeWidth: 2,
      })
    case 'recent':
      return Icon(h, 'Clock', Clock, { class: 'h-3 w-3 text-muted-foreground', strokeWidth: 1.5 })
    case 'pending':
    case 'idle':
      return Icon(h, 'Circle', Circle, { class: 'h-3 w-3 text-muted-foreground', strokeWidth: 1.5 })
  }
}

const sectionLabelColor = (icon: SidebarSectionIcon) => {
  switch (icon) {
    case 'unread':
      return 'text-[var(--terminal-accent)]'
    case 'running':
      return 'text-[var(--terminal-success)]'
    case 'needs_approval':
    case 'lost':
    case 'interrupt_requested':
      return 'text-[var(--terminal-warning)]'
    case 'failed':
      return 'text-[var(--terminal-error)]'
    default:
      return 'text-muted-foreground'
  }
}

// Draw it as `SidebarSectionHeader(h, { icon, label, count?, onClick?: ClickedHeader() })`; it is a button when `onClick` is given, a div otherwise.
export const SidebarSectionHeader = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly icon: SidebarSectionIcon
    readonly label: string
    readonly count?: number | undefined
    readonly onClick?: NoInfer<Msg> | undefined
  },
) => {
  const { icon, label, count, onClick } = input
  const content = [
    h.span.class('flex h-3 w-3 shrink-0 items-center justify-center').children(SectionIcon(h, icon)),
    h.span
      .class(cn('flex-1 text-left text-[10px] font-medium uppercase tracking-[0.15em]', sectionLabelColor(icon)))
      .children(label),
    count !== undefined
      ? h.span.class('bg-sidebar-accent px-1.5 text-[10px] tabular-nums text-muted-foreground').children(String(count))
      : undefined,
  ]

  if (onClick !== undefined) {
    return h.button
      .attr('type', 'button')
      .on('click', onClick)
      .class('flex w-full cursor-pointer items-center gap-2 px-3 pb-1 pt-2.5 transition-colors hover:bg-sidebar-accent')
      .children(content)
  }

  return h.div.class('flex items-center gap-2 px-3 pb-1 pt-2.5').children(content)
}
