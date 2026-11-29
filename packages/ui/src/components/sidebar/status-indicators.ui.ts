import type { Html } from '@effect/ui/html'
import { ArrowRight, Gauge, MessageCircleQuestionMark, TriangleAlert } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { SyncGridAnimation } from '../sync-grid-animation.ui'
import type { TaskStatus } from './types'

export const UnreadBullet = <Msg>(h: Html.H<Msg>) =>
  h.span.attr('aria-label', 'Unread').class('size-1.5 rounded-none bg-primary')

// lucide-react's `MessageCircleQuestion` is the alias of `MessageCircleQuestionMark`, which names its class.
const needsApprovalIcon = <Msg>(h: Html.H<Msg>) =>
  Icon(h, 'MessageCircleQuestionMark', MessageCircleQuestionMark, {
    class: 'h-3.5 w-3.5 animate-pulse-warning text-[var(--terminal-warning)]',
    strokeWidth: 2,
  })

const warningAlert = <Msg>(h: Html.H<Msg>, classes: string) =>
  Icon(h, 'TriangleAlert', TriangleAlert, { class: classes, strokeWidth: 2 })

const runningGrid = <Msg>(h: Html.H<Msg>, color: string) =>
  SyncGridAnimation(h, { variant: 'ring', synchronized: true, size: 'sm', class: color })

const snakeGrid = <Msg>(h: Html.H<Msg>) =>
  SyncGridAnimation(h, { variant: 'snake', synchronized: true, size: 'sm', speed: 120, class: 'text-muted-foreground' })

export const renderTaskStatusIndicator = <Msg>(h: Html.H<Msg>, status?: TaskStatus) => {
  switch (status) {
    case 'needs_approval':
      return needsApprovalIcon(h)
    case 'failed':
      return warningAlert(h, 'h-3.5 w-3.5 animate-pulse-error text-[var(--terminal-error)]')
    case 'lost':
      return warningAlert(h, 'h-3.5 w-3.5 text-[var(--terminal-warning)]')
    case 'running':
      return runningGrid(h, 'text-[var(--terminal-success)]')
    case 'pending':
      return snakeGrid(h)
    case 'interrupt_requested':
      return runningGrid(h, 'text-[var(--terminal-warning)]')
    case 'has_next_step':
      return Icon(h, 'ArrowRight', ArrowRight, {
        class: 'h-3.5 w-3.5 animate-pulse-success text-[var(--terminal-success)]',
        strokeWidth: 2,
      })
    default:
      return null
  }
}

export const renderSessionStatusIndicator = <Msg>(h: Html.H<Msg>, status?: string | null) => {
  switch (status) {
    case 'running':
      return runningGrid(h, 'text-[var(--terminal-success)]')
    case 'interrupt_requested':
      return runningGrid(h, 'text-[var(--terminal-warning)]')
    case 'needs_approval':
      return needsApprovalIcon(h)
    case 'failed':
      return warningAlert(h, 'h-3.5 w-3.5 text-[var(--terminal-error)]')
    case 'lost':
      return warningAlert(h, 'h-3.5 w-3.5 text-[var(--terminal-warning)]')
    case 'waiting_for_usage_limit':
      return Icon(h, 'Gauge', Gauge, { class: 'h-3.5 w-3.5 text-[var(--terminal-warning)]', strokeWidth: 2 })
    case 'launching':
    case 'ready_for_launch':
    case 'resuming':
      return snakeGrid(h)
    default:
      return null
  }
}
