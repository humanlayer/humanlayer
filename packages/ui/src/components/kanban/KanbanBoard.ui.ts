import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { ContextMenu, ContextMenuContent, ContextMenuItem } from '../context-menu.ui'
import { SessionLabelBadge } from '../session-label-badge.ui'
import { renderTaskStatusIndicator, UnreadBullet } from '../sidebar/status-indicators.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '../tooltip.ui'
import type { KanbanCard as KanbanCardModel, KanbanOwner } from './types'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const MONTH_MS = 30 * DAY_MS
const OLD_TASK_AGE_MS = 14 * DAY_MS
const MONO_FONT = '"IBM Plex Mono", monospace'

export function formatKanbanCardAge(createdAtMs: number, nowMs = Date.now()): string {
  const ageMs = Math.max(0, nowMs - createdAtMs)

  if (ageMs < HOUR_MS) return `${Math.max(1, Math.floor(ageMs / MINUTE_MS))}m`
  if (ageMs < DAY_MS) return `${Math.floor(ageMs / HOUR_MS)}h`
  if (ageMs < MONTH_MS) return `${Math.floor(ageMs / DAY_MS)}d`
  return `${Math.floor(ageMs / MONTH_MS)}mo`
}

export function formatKanbanCardAgeLong(createdAtMs: number, nowMs = Date.now()): string {
  const ageMs = Math.max(0, nowMs - createdAtMs)

  if (ageMs < HOUR_MS) return formatAgeUnit(Math.max(1, Math.floor(ageMs / MINUTE_MS)), 'minute')
  if (ageMs < DAY_MS) return formatAgeUnit(Math.floor(ageMs / HOUR_MS), 'hour')
  if (ageMs < MONTH_MS) return formatAgeUnit(Math.floor(ageMs / DAY_MS), 'day')
  return formatAgeUnit(Math.floor(ageMs / MONTH_MS), 'month')
}

function formatAgeUnit(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

// React's `useMountEffect` on the card: a card that mounts focused scrolls into view.
// The caller keys the card by focus state (this port does, in `KanbanCard`), so that gaining focus draws the card again.
const ScrollKanbanCardIntoView = Mount.make(
  'ScrollKanbanCardIntoView',
  { args: { focused: Schema.Boolean } },
  (node: HTMLElement, { focused }) =>
    Effect.sync(() => {
      if (focused) {
        node.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    }).pipe(Effect.as(Component.noop)),
)

const ownerKey = (owner: KanbanOwner, index: number) => owner.id ?? `${owner.initials}-${index}`

const OwnerAvatarStack = <Msg>(h: Html.H<Msg>, input: { readonly owners: ReadonlyArray<KanbanOwner> }) => {
  const { owners } = input
  const visibleOwners = owners.slice(0, 3)
  const extraCount = Math.max(owners.length - visibleOwners.length, 0)

  return h.div
    .class('flex shrink-0 -space-x-1.5')
    .attr('aria-label', `${owners.length} task owner${owners.length === 1 ? '' : 's'}`)
    .children(
      visibleOwners.map((owner, index) =>
        owner.avatarUrl
          ? h.img
              .key(ownerKey(owner, index))
              .attrs({ src: owner.avatarUrl, alt: owner.initials })
              .class('h-6 w-6 shrink-0 object-cover')
              .style({ border: '1px solid var(--terminal-bg)' })
          : h.div
              .key(ownerKey(owner, index))
              .class('flex h-6 w-6 shrink-0 items-center justify-center text-xs font-medium')
              .style({
                backgroundColor: 'var(--terminal-bg-alt)',
                border: '1px solid var(--terminal-border)',
                color: 'var(--terminal-fg)',
              })
              .children(owner.initials),
      ),
      extraCount > 0
        ? h.div
            .class('flex h-6 w-6 shrink-0 items-center justify-center text-[10px] font-medium')
            .style({
              backgroundColor: 'var(--terminal-bg-alt)',
              border: '1px solid var(--terminal-border)',
              color: 'var(--terminal-fg-dim)',
            })
            .children(`+${extraCount}`)
        : null,
    )
}

const KanbanCardContent = <Msg>(h: Html.H<Msg>, input: { readonly card: KanbanCardModel }) => {
  const { card } = input
  const owners =
    card.owners && card.owners.length > 0
      ? card.owners
      : [{ initials: card.ownerInitials, avatarUrl: card.ownerAvatarUrl }]
  const ageLabel = card.ageTimestampMs === undefined ? null : formatKanbanCardAge(card.ageTimestampMs)
  const ageTooltip =
    card.ageTimestampMs === undefined ? null : `Last updated ${formatKanbanCardAgeLong(card.ageTimestampMs)} ago`
  const isOld = card.ageTimestampMs !== undefined && Date.now() - card.ageTimestampMs >= OLD_TASK_AGE_MS

  const ageSpan = h.span
    .class(isOld ? 'px-1 py-0.5 text-[10px] leading-none' : 'text-xs leading-none')
    .style(
      isOld
        ? {
            border: '1px solid color-mix(in srgb, var(--terminal-warning) 35%, transparent)',
            backgroundColor: 'color-mix(in srgb, var(--terminal-warning) 8%, transparent)',
            color: 'color-mix(in srgb, var(--terminal-warning) 80%, var(--terminal-fg))',
          }
        : { color: 'color-mix(in srgb, var(--terminal-fg) 80%, transparent)' },
    )

  return h.div
    .class('flex flex-col gap-2')
    .children(
      h.div
        .class('flex items-start justify-between gap-2')
        .children(
          h.span
            .class('line-clamp-2 min-w-0 flex-1 text-sm leading-tight [overflow-wrap:anywhere]')
            .attr('title', card.title)
            .style({ color: 'var(--terminal-fg)' })
            .children(card.title),
          OwnerAvatarStack(h, { owners }),
        ),
      h.div
        .class('flex items-center justify-between gap-2')
        .children(
          h.div
            .class('flex items-center gap-1.5')
            .children(
              ageLabel && ageTooltip
                ? Tooltip(h, {
                    key: card.id,
                    props: {},
                    view: (tooltip) =>
                      TooltipSpanTrigger(tooltip, ageSpan).children(
                        ageLabel,
                        TooltipContent(h, tooltip, { children: [ageTooltip] }),
                      ),
                  })
                : null,
              card.isDraft
                ? SessionLabelBadge(h, { label: { name: 'rpi:todo', title: 'draft' } })
                : SessionLabelBadge(h, { label: card.workflowLabel }),
            ),
          h.div
            .class('flex items-center gap-2')
            .children(
              card.isUnread === true ? UnreadBullet(h) : null,
              renderTaskStatusIndicator(h, card.status),
              card.commentCount !== undefined && card.commentCount > 0
                ? h.div
                    .class('flex items-center gap-1.5')
                    .children(
                      h.div
                        .class('flex -space-x-1.5')
                        .children(
                          (card.commenters ?? [])
                            .slice(0, 3)
                            .map((commenter, i) =>
                              h.img
                                .key(String(i))
                                .attrs({ src: commenter.avatarUrl, alt: commenter.name })
                                .class('h-4 w-4 object-cover')
                                .style({ border: '1px solid var(--terminal-bg)' }),
                            ),
                        ),
                      h.span.class('text-xs').style({ color: 'var(--terminal-fg-dim)' }).children(String(card.commentCount)),
                    )
                : null,
            ),
        ),
    )
}

type TaskHandler<Msg> = (taskId: string) => Msg

// The handlers are the React props of the same names, as functions from the card's task id to a message.
// `onCreateSession`, `onForceArchiveTask` and `onForceRenameTask` are nullable, not optional, as in React.
export interface KanbanCardInput<Msg> {
  readonly card: KanbanCardModel
  readonly isFocused?: boolean | undefined
  readonly onMouseEnter?: Msg | undefined
  readonly onClick?: Msg | undefined
  readonly onCreateSession: TaskHandler<Msg> | null
  readonly onArchiveTask?: TaskHandler<Msg> | undefined
  readonly onRenameTask?: TaskHandler<Msg> | undefined
  readonly onCopyTaskUrl?: TaskHandler<Msg> | undefined
  readonly onForceArchiveTask: TaskHandler<Msg> | null
  readonly onForceRenameTask: TaskHandler<Msg> | null
}

/**
 * Pure presentational kanban card, drawn in a list as `KanbanCard(h, { card, ... })`: the column's cards need no key of their own.
 * With a context-menu handler the card is a headless context menu keyed by the task id (and focus), as the card's React wrapper was.
 * The trigger is the kit's `display: contents` div around the card; the popup is drawn inside it, before the card, out of flow.
 */
export const KanbanCard = <Msg>(h: Html.H<Msg>, input: KanbanCardInput<Msg>) => {
  const { card, onCreateSession, onArchiveTask, onRenameTask, onCopyTaskUrl, onForceArchiveTask, onForceRenameTask } =
    input
  const isFocused = input.isFocused === true
  const identity = `${card.id}-${isFocused ? 'focused' : 'idle'}`

  const base = h.div
    .key(identity)
    .attr('data-kanban-task-id', card.id)
    .class(
      isFocused
        ? 'cursor-pointer border-l-2 p-3 transition-colors duration-200 border-l-[var(--terminal-accent)] bg-accent/10'
        : 'cursor-pointer border-l-2 p-3 transition-colors duration-200 border-l-transparent bg-accent/5 hover:bg-accent/10',
    )
    .style({ fontFamily: MONO_FONT, borderRadius: '0' })
    .onMount(ScrollKanbanCardIntoView({ focused: isFocused }))
  const withEnter = input.onMouseEnter === undefined ? base : base.on('mouseenter', input.onMouseEnter)
  const cardRoot = (input.onClick === undefined ? withEnter : withEnter.on('click', input.onClick)).children(
    KanbanCardContent(h, { card }),
  )

  // Only wrap in a right-click context menu when a handler is supplied, so pure stories render exactly as before.
  if (
    onCreateSession === null &&
    !onArchiveTask &&
    !onRenameTask &&
    !onCopyTaskUrl &&
    onForceArchiveTask === null &&
    onForceRenameTask === null
  ) {
    return cardRoot
  }

  const entries: ReadonlyArray<{
    readonly value: string
    readonly label: string
    readonly variant: 'default' | 'destructive'
    readonly handler: TaskHandler<Msg>
  }> = [
    ...(onCreateSession === null
      ? []
      : [{ value: 'create-session', label: 'Create Session', variant: 'default' as const, handler: onCreateSession }]),
    ...(onCopyTaskUrl
      ? [{ value: 'copy-task-url', label: 'Copy Task URL', variant: 'default' as const, handler: onCopyTaskUrl }]
      : []),
    ...(onRenameTask
      ? [{ value: 'rename', label: 'Rename', variant: 'default' as const, handler: onRenameTask }]
      : []),
    ...(onArchiveTask
      ? [{ value: 'archive', label: 'Archive', variant: 'default' as const, handler: onArchiveTask }]
      : []),
    ...(onForceArchiveTask === null
      ? []
      : [{ value: 'force-archive', label: 'Archive', variant: 'destructive' as const, handler: onForceArchiveTask }]),
    ...(onForceRenameTask === null
      ? []
      : [{ value: 'force-rename', label: 'Rename', variant: 'destructive' as const, handler: onForceRenameTask }]),
  ]

  return ContextMenu(h, {
    key: identity,
    props: { items: entries.map(({ value, label }) => ({ value, label })) },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => entries.find((entry) => entry.value === value)?.handler(card.id),
    },
    view: (menu) =>
      menu
        .trigger(h.div.class('contents').attr('tabindex', '-1'))
        .children(
          ContextMenuContent(h, menu, {
            class: 'w-fit',
            children: entries.map((entry) =>
              ContextMenuItem(h, menu, { value: entry.value, class: 'whitespace-nowrap', variant: entry.variant }).children(
                entry.label,
              ),
            ),
          }),
          cardRoot.attrs({ 'data-slot': 'context-menu-trigger', 'data-state': menu.open ? 'open' : 'closed' }),
        ),
  })
}

/**
 * Pure column shell: a header (title + count badge) over a vertical, scrollable stack. The caller chains the cards:
 * `KanbanColumn(h, { title, count }).children(cards)`.
 */
export const KanbanColumn = <Msg>(h: Html.H<Msg>, input: { readonly title: string; readonly count: number }) =>
  h.div.class('flex flex-1 flex-col gap-2 overflow-y-auto px-2 py-0.5').forward((stack) =>
    h.div
      .class('flex h-full min-w-72 flex-1 flex-col')
      .style({ fontFamily: MONO_FONT })
      .children(
        h.div
          .class('flex items-center justify-between px-2 pb-3')
          .children(
            h.h3
              .class('text-sm font-semibold uppercase tracking-wider')
              .style({ color: 'var(--terminal-fg)' })
              .children(input.title),
            h.span
              .class('flex h-5 min-w-5 items-center justify-center px-1 text-xs')
              .style({ backgroundColor: 'var(--terminal-bg)', color: 'var(--terminal-fg-dim)' })
              .children(String(input.count)),
          ),
        stack,
      ),
  )

/** Pure read-only kanban board: a horizontal, scrollable row of columns. The caller chains them: `KanbanBoard(h).children(columns)`. */
export const KanbanBoard = <Msg>(h: Html.H<Msg>) =>
  h.div
    .class('flex h-full gap-2 overflow-x-auto p-4')
    .style({ backgroundColor: 'var(--terminal-bg)', fontFamily: MONO_FONT })
