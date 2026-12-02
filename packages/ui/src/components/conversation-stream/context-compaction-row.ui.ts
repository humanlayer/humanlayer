import type { Html } from '@effect/ui/html'
import { ChevronDown, Minimize2 } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { MarkdownRenderer } from '../markdown-renderer.ui'
import { contextCompactionTokensLabel, type ContextCompactionPayload } from './utils/context-compaction'

export interface ContextCompactionRowProps {
  payload: ContextCompactionPayload
  eventId?: string
  isFocused?: boolean
  /** While the composer owns focus the accent bar hides, matching the other row types. */
  isEditorFocused?: boolean
  /** Summary the agent carried across the boundary; when present the row expands to show it. */
  summary?: string
  isSummaryExpanded?: boolean
  onToggleSummary?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
}

function rowClassName(input: { isFocused: boolean; isEditorFocused: boolean; isExpandable: boolean }): string {
  const focusClasses = input.isFocused
    ? cn('bg-accent/5', input.isEditorFocused ? 'border-l-transparent' : 'border-l-[var(--terminal-accent)]')
    : 'border-l-transparent'
  const interactionClasses = input.isExpandable && cn('cursor-pointer', !input.isFocused && 'hover:bg-muted/10')
  return cn('group border-l-2 px-4 py-3 transition-colors duration-200', focusClasses, interactionClasses)
}

const ContextCompactionHeader = <Msg>(
  h: Html.H<Msg>,
  input: { payload: ContextCompactionPayload; isExpandable: boolean; isSummaryExpanded: boolean },
) => {
  const { payload, isExpandable, isSummaryExpanded } = input
  const title = payload.trigger === 'auto' ? 'Context compacted automatically' : 'Context compacted'
  const tokens = contextCompactionTokensLabel(payload)
  return h.div
    .class('flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground')
    .children(
      isExpandable
        ? Icon(h, 'ChevronDown', ChevronDown, {
            class: cn('h-3 w-3 transition-transform', !isSummaryExpanded && '-rotate-90'),
          })
        : Icon(h, 'Minimize2', Minimize2, { class: 'h-3 w-3' }),
      h.span.children(title),
      tokens
        ? h.span.class('text-muted-foreground/60 normal-case tracking-normal').children('· ', tokens, ' tokens')
        : null,
      isExpandable && !isSummaryExpanded
        ? h.span.class('text-muted-foreground/60 normal-case tracking-normal').children('· Summary')
        : null,
    )
}

// Status row marking a context-compaction boundary. The handlers are the messages the row sends:
// `ContextCompactionRow(h, { payload, summary, isSummaryExpanded, onToggleSummary: ClickedSummary(), ... })`.
// The row is expandable when `summary` and `onToggleSummary` are both given.
export const ContextCompactionRow = <Msg>(
  h: Html.H<Msg>,
  input: Omit<ContextCompactionRowProps, 'onToggleSummary' | 'onMouseEnter' | 'onMouseLeave'> & {
    readonly onToggleSummary?: NoInfer<Msg> | undefined
    readonly onMouseEnter?: NoInfer<Msg> | undefined
    readonly onMouseLeave?: NoInfer<Msg> | undefined
  },
) => {
  const {
    payload,
    eventId,
    isFocused = false,
    isEditorFocused = false,
    summary,
    isSummaryExpanded = false,
    onToggleSummary,
    onMouseEnter,
    onMouseLeave,
  } = input
  const isExpandable = summary !== undefined && onToggleSummary !== undefined
  const row = h.div
    .attrs({
      'data-event-id': eventId,
      role: isExpandable ? 'button' : undefined,
      tabindex: isExpandable ? '0' : undefined,
      'aria-expanded': isExpandable ? String(isSummaryExpanded) : undefined,
    })
    .class(rowClassName({ isFocused, isEditorFocused, isExpandable }))
    .on('click', () => onToggleSummary)
    .on('mouseenter', () => onMouseEnter)
    .on('mouseleave', () => onMouseLeave)
  return (
    isExpandable
      ? // Enter and Space from the row itself only: the summary's own handler below takes the keys of what it holds.
        row.on('keydown', ({ key }) => (key === 'Enter' || key === ' ' ? onToggleSummary : undefined), {
          preventDefault: true,
        })
      : row
  ).children(
    ContextCompactionHeader(h, { payload, isExpandable, isSummaryExpanded }),
    summary !== undefined && isSummaryExpanded
      ? h.div
          .class('mt-2 border-l-2 border-muted/20 pl-3 text-sm')
          // Handlers go to the innermost element only, so these two keep clicks and keys inside the summary off the row.
          .on('click', () => undefined)
          .on('keydown', () => undefined)
          .children(MarkdownRenderer(h, { props: { content: summary } }))
      : null,
  )
}
