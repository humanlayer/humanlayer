import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { VirtualList } from '@effect/ui-kit/VirtualList'
import { Effect, Schema, Stream } from 'effect'

import { opaque } from '../effect-ui/opaque'
import { cn } from '../lib/utils'
import { EventIcon } from './event-icon.ui'
import {
  type AgentEventGroup,
  buildAgentGroups,
  getEventTextParts,
  getVisibleMinimapEvents,
  isMinimapRowFocused,
  type MinimapEvent,
} from './vertical-minimap'

const MINIMAP_AT_BOTTOM_THRESHOLD_PX = 72
const ROW_PITCH_PX = 36
const OVERSCAN = 12
const INITIAL_COUNT = 20

export const VerticalMinimapProps = Schema.Struct({
  events: opaque<ReadonlyArray<MinimapEvent>>(),
  workingDirectory: Schema.optional(Schema.String),
  focusedEventId: Schema.NullOr(opaque<string>()),
  isRunning: Schema.optional(Schema.Boolean),
  maxEventIndex: Schema.optional(Schema.Number),
  className: Schema.optional(Schema.String),
  virtualized: Schema.optional(Schema.Boolean),
})

export const VerticalMinimapEvents = UiSchema.TaggedEnum({
  Picked: { eventId: opaque<string>() },
})

const VerticalMinimapMessage = UiSchema.TaggedEnum({
  ClickedBlock: { eventId: opaque<string>() },
})

interface BlockInput {
  readonly event: MinimapEvent
  readonly workingDirectory?: string | undefined
  readonly isFocused: boolean
  readonly agentGroup?: AgentEventGroup | undefined
}

// Call: `VerticalMinimapBlock(h, { event, workingDirectory, isFocused, agentGroup }).on('click', ...)`.
const VerticalMinimapBlock = <Msg>(h: Html.H<Msg>, input: BlockInput) => {
  const { event, workingDirectory, isFocused, agentGroup } = input
  const isDenied = event?.approvalStatus === 'denied'
  let hasPendingApproval = Boolean(event?.approvalStatus === 'pending')

  // Check if any sub-agents have pending approval
  if (agentGroup) {
    hasPendingApproval = agentGroup.hasPendingApproval
  }

  const textParts = getEventTextParts(event, workingDirectory)

  return h.div
    .attrs({ 'data-event-id': String(event.id) })
    .class(
      cn(
        'relative flex items-center justify-start px-2 py-1.5 transition-[background-color,border-color,opacity] duration-200 w-full h-8 shrink-0 animate-in border-l-4 border-transparent gap-1.5',
        {
          // Background colors based on event type - consistent opacity for all states
          'bg-[color-mix(in_srgb,var(--terminal-color-2)_25%,transparent)]':
            event?.eventType === 'message' && event?.role === 'user' && !isDenied,
          'bg-[color-mix(in_srgb,var(--terminal-color-3)_25%,transparent)]':
            event?.eventType === 'message' && event?.role === 'assistant' && !isDenied,
          'bg-[color-mix(in_srgb,var(--terminal-color-5)_25%,transparent)]':
            event?.eventType === 'tool_call' && !isDenied,
          'bg-[color-mix(in_srgb,var(--terminal-color-1)_30%,transparent)]': isDenied,
          // Focus indicator - thick left border
          '!border-l-foreground': isFocused,
          // will-change promotes the row to its own compositor layer so the infinite opacity loop doesn't re-rasterize the minimap every frame.
          'animate-pulse will-change-[opacity]': hasPendingApproval,
          // Interaction - subtle hover effect
          'cursor-pointer hover:opacity-80': true,
        },
      ),
    )
    .children(
      h.span.class('flex-shrink-0').children(
        EventIcon(h, {
          eventType: event.eventType,
          role: event.role,
          toolName: event.toolName,
          isCompleted: event.isCompleted,
          isNamedSubagent: textParts.isNamedSubagent,
          size: 'sm',
          class: 'text-foreground',
        }),
      ),
      h.span
        .attrs({
          title: textParts.detail ? `${textParts.prefix} ${textParts.content} (${textParts.detail})` : undefined,
        })
        .class('text-xs font-mono text-foreground flex flex-1 min-w-0 items-center')
        .children(
          h.span.class('font-semibold shrink-0').children(textParts.prefix),
          textParts.content !== '' &&
            h.span
              .class(cn('truncate', textParts.detail && 'ml-1 shrink-0 max-w-[45%]'))
              .children(textParts.detail ? textParts.content : `: ${textParts.content}`),
          textParts.detail &&
            h.span
              .class('ml-1 flex min-w-0 flex-1')
              .children(
                h.span.class('shrink-0').children('('),
                h.span.class('truncate').children(textParts.detail),
                h.span.class('shrink-0').children(')'),
              ),
        ),
      agentGroup &&
        (agentGroup?.subAgentEvents?.length ?? 0) > 0 &&
        h.span
          .class('ml-auto text-xs text-muted-foreground flex-shrink-0')
          .children(`+${agentGroup.toolCallCount}`),
    )
}

// Keeps the non-virtualized list positioned as the React effect did: reveal the focused row when the focus target changes, otherwise follow the end while the user is at the bottom.
export const SynchronizeMinimapScroll = Mount.make(
  'SynchronizeMinimapScroll',
  {
    args: {
      rowCount: Schema.Number,
      focusedEventId: Schema.NullOr(opaque<string>()),
      focusedRowIndex: Schema.Number,
      visibleEventId: Schema.NullOr(Schema.String),
    },
  },
  (container: HTMLElement, args, changes) =>
    Effect.gen(function* () {
      let isAtBottom = true
      let hasPositioned = false
      let previousRowCount = 0
      let previousFocusedEventId = args.focusedEventId
      let previousFocusedRowIndex = -1

      const updateIsAtBottom = () => {
        isAtBottom =
          container.scrollHeight - container.scrollTop - container.clientHeight < MINIMAP_AT_BOTTOM_THRESHOLD_PX
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateIsAtBottom)
          updateIsAtBottom()
          resizeObserver?.observe(container)
          container.addEventListener('scroll', updateIsAtBottom, { passive: true })
          return resizeObserver
        }),
        (resizeObserver) =>
          Effect.sync(() => {
            resizeObserver?.disconnect()
            container.removeEventListener('scroll', updateIsAtBottom)
          }),
      )

      const synchronize = (next: typeof args) => {
        const isInitialPosition = !hasPositioned
        const focusTargetChanged =
          previousFocusedEventId !== next.focusedEventId || previousFocusedRowIndex !== next.focusedRowIndex

        hasPositioned = true
        const rowCountBefore = previousRowCount
        previousRowCount = next.rowCount
        previousFocusedEventId = next.focusedEventId
        previousFocusedRowIndex = next.focusedRowIndex
        if (next.rowCount === 0) {
          return
        }

        if (next.focusedRowIndex >= 0 && (isInitialPosition || focusTargetChanged)) {
          const focusedElement =
            next.visibleEventId === null
              ? null
              : container.querySelector<HTMLElement>(`[data-event-id="${next.visibleEventId}"]`)
          const elementRect = focusedElement?.getBoundingClientRect()
          const containerRect = container.getBoundingClientRect()
          if (elementRect && elementRect.top < containerRect.top) {
            container.scrollTop -= containerRect.top - elementRect.top
          } else if (elementRect && elementRect.bottom > containerRect.bottom) {
            container.scrollTop += elementRect.bottom - containerRect.bottom
          }
          updateIsAtBottom()
          return
        }

        if (isInitialPosition || (next.rowCount > rowCountBefore && isAtBottom)) {
          container.scrollTop = container.scrollHeight
          updateIsAtBottom()
        }
      }

      yield* Stream.runForEach(changes, (next) => Effect.sync(() => synchronize(next)))
    }).pipe(Effect.as(Component.noop)),
)

const runningRow = <Msg>(h: Html.H<Msg>) =>
  h.div.class('w-full h-8 shrink-0 animate-pulse bg-[var(--terminal-accent)] opacity-50')

// Call (inside a React tree): `<Island component={VerticalMinimap} props={...} onEmit={...} />`; or `VerticalMinimap(h, { props, onEmit: { Picked: ({ eventId }) => Msg } })`.
export const VerticalMinimap = Html.component({
  name: 'VerticalMinimap',
  props: VerticalMinimapProps,
  model: Schema.Struct({}),
  message: VerticalMinimapMessage,
  events: VerticalMinimapEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedBlock: ($, { eventId }) => $.emit(VerticalMinimapEvents.Picked({ eventId })),
  },
  view: (h) => {
    const {
      events,
      workingDirectory,
      focusedEventId,
      isRunning = false,
      maxEventIndex,
      className,
      virtualized = true,
    } = h.props

    const filteredEvents = maxEventIndex === undefined ? events : events.slice(0, maxEventIndex)
    const { agentGroups } = buildAgentGroups([...filteredEvents])
    const eventsToRender = getVisibleMinimapEvents([...events], maxEventIndex)
    const rowCount = eventsToRender.length + (isRunning ? 1 : 0)
    const focusedRowIndex =
      focusedEventId === null
        ? -1
        : eventsToRender.findIndex((event) => isMinimapRowFocused(event, focusedEventId, agentGroups))

    const block = (event: MinimapEvent) =>
      VerticalMinimapBlock(h, {
        event,
        workingDirectory,
        isFocused: isMinimapRowFocused(event, focusedEventId, agentGroups),
        agentGroup: event.toolId ? agentGroups.get(event.toolId) : undefined,
      }).on('click', () => VerticalMinimapMessage.ClickedBlock({ eventId: event.id }))

    const rootClass = cn('flex flex-col h-full', className)

    if (!virtualized) {
      const focusedEvent = focusedRowIndex >= 0 ? eventsToRender[focusedRowIndex] : undefined
      return h.div.class(rootClass).children(
        h.div
          .class('flex-1 overflow-y-auto pr-1 vertical-minimap-scrollbar')
          .onMount(
            SynchronizeMinimapScroll({
              rowCount,
              focusedEventId,
              focusedRowIndex,
              visibleEventId: focusedEvent ? String(focusedEvent.id) : null,
            }),
          )
          .children(
            h.div
              .class('flex flex-col gap-1 p-1')
              .children(
                eventsToRender.map((event) => block(event).key(String(event.id))),
                isRunning && runningRow(h),
              ),
          ),
      )
    }

    const keys = [...eventsToRender.map((event) => String(event.id)), ...(isRunning ? [`running-${eventsToRender.length}`] : [])]
    const focusedKey = focusedRowIndex >= 0 ? keys[focusedRowIndex] : undefined
    const scrollTo =
      rowCount === 0
        ? undefined
        : focusedKey === undefined
          ? { target: { _tag: 'End' as const }, id: 'initial' }
          : {
              target: { _tag: 'Key' as const, key: focusedKey },
              align: 'nearest' as const,
              id: `${focusedKey}:${focusedRowIndex}`,
            }

    return VirtualList(h, {
      props: {
        keys,
        itemSize: ROW_PITCH_PX,
        measure: false,
        overscan: OVERSCAN,
        layout: 'absolute',
        initialCount: INITIAL_COUNT,
        followEnd: { threshold: MINIMAP_AT_BOTTOM_THRESHOLD_PX },
        scrollTo,
      },
      view: (virtualList) =>
        h.div.class(rootClass).children(
          virtualList
            .viewport(h.div)
            // The kit makes an overflowing viewport a tab stop; the React list had none.
            .attr('tabindex', undefined)
            .class('flex-1 overflow-y-auto pr-1 vertical-minimap-scrollbar')
            .children(
              virtualList
                .list(h.div)
                .attrs({ role: 'presentation' })
                .class('relative p-1')
                .children(
                  virtualList.items.map((index) => {
                    const key = keys[index]
                    if (key === undefined) {
                      return undefined
                    }
                    const event = eventsToRender[index]
                    return virtualList
                      .item({ element: h.div.key(key), index })
                      .attrs({ role: 'presentation' })
                      .class('px-1 pt-1')
                      .children(event ? block(event) : runningRow(h))
                  }),
                ),
            ),
        ),
    })
  },
})
