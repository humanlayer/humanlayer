import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { VirtualList } from '@effect/ui-kit/VirtualList'
import { Effect, Schema, Stream } from 'effect'

import { opaque } from '../effect-ui/opaque'
import { cn } from '../lib/utils'
import { EventIcon, type EventRole, type EventType } from './event-icon.ui'
import { isAgentToolName, normalizeToolName } from '../lib/tool-names'
import { contextCompactionTokensLabel, parseContextCompaction } from './conversation-stream/utils/context-compaction'
import { formatFilePath } from './conversation-stream/utils/formatters'

const MINIMAP_AT_BOTTOM_THRESHOLD_PX = 72

// --- Types ---

export type ApprovalStatus = 'pending' | 'approved' | 'denied'

export interface MinimapEvent {
  id: string
  eventType: EventType
  role?: EventRole
  toolName?: string
  toolId?: string
  parentToolUseId?: string
  approvalStatus?: ApprovalStatus
  isCompleted?: boolean
  toolInputJson?: string
  content?: string
}

export interface AgentEventGroup {
  parentAgent: MinimapEvent
  subAgentEvents: MinimapEvent[]
  toolCallCount: number
  hasPendingApproval: boolean
}

interface EventTextParts {
  prefix: string
  content: string
  detail?: string
  isNamedSubagent?: boolean
}

function splitFilePath(filePath: string): { fileName: string; pathDetail?: string } {
  const fileName = filePath.split(/[\\/]/).filter(Boolean).pop() ?? filePath
  return fileName === filePath ? { fileName } : { fileName, pathDetail: filePath }
}

function formatToolNameLabel(name: string | undefined): string {
  if (!name) return 'Tool'

  const parts = name.split(/[^a-zA-Z0-9]+/).filter(Boolean)
  if (parts.length === 0) return name

  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

function safeParseToolInput(toolInputJson: string | undefined): Record<string, unknown> {
  if (!toolInputJson) return {}

  try {
    const parsed = JSON.parse(toolInputJson)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

// --- Event Text Parsing ---

export function getEventTextParts(event: MinimapEvent, workingDirectory?: string): EventTextParts {
  const type = event?.eventType
  const toolName = event?.toolName
  const normalizedToolName = normalizeToolName(toolName)
  const toolInput = safeParseToolInput(event?.toolInputJson)

  switch (type) {
    case 'tool_call':
      switch (normalizedToolName) {
        case 'write':
        case 'read':
        case 'edit': {
          const filePath = typeof toolInput.file_path === 'string' ? toolInput.file_path : 'file'
          const displayPath = formatFilePath(filePath, workingDirectory)
          const { fileName, pathDetail } = splitFilePath(displayPath)
          return {
            prefix: normalizedToolName.charAt(0).toUpperCase() + normalizedToolName.slice(1),
            content: fileName,
            detail: pathDetail,
          }
        }
        case 'bash': {
          const cmd = typeof toolInput.command === 'string' ? toolInput.command : ''
          return {
            prefix: 'Bash',
            content: cmd.slice(0, 30) + (cmd.length > 30 ? '...' : ''),
          }
        }
        case 'task':
        case 'agent':
        case 'subagent':
        case 'functionsagent': {
          const agentName =
            typeof toolInput.subagent_type === 'string' && toolInput.subagent_type.length > 0
              ? toolInput.subagent_type
              : formatToolNameLabel(event?.toolName)
          const description = typeof toolInput.description === 'string' ? toolInput.description : ''
          return {
            prefix: agentName,
            content: description,
            isNamedSubagent: typeof toolInput.subagent_type === 'string' && toolInput.subagent_type.length > 0,
          }
        }
        case 'skill': {
          const skillName = typeof toolInput.skill === 'string'
            ? toolInput.skill
            : typeof toolInput.name === 'string'
              ? toolInput.name
              : ''
          return {
            prefix: 'Skill',
            content: skillName,
          }
        }
        case 'mcphumanlayerupdateartifactcomments': {
          const artifactName = typeof toolInput.artifact_filename === 'string' ? toolInput.artifact_filename : ''
          return { prefix: 'CommentResolve', content: artifactName }
        }
        case 'mcphumanlayerreplytoartifactcomment': {
          const artifactName = typeof toolInput.artifact_filename === 'string' ? toolInput.artifact_filename : ''
          return { prefix: 'CommentReply', content: artifactName }
        }
        case 'mcphumanlayergetartifactcomments': {
          const artifactName = typeof toolInput.artifact_filename === 'string' ? toolInput.artifact_filename : ''
          return { prefix: 'CommentGet', content: artifactName }
        }
        default:
          return { prefix: formatToolNameLabel(toolName), content: '' }
      }
    case 'message':
      return {
        prefix: event?.role === 'user' ? 'User' : 'Assistant',
        content: event?.content || '',
      }
    case 'system': {
      const compaction = parseContextCompaction({ eventType: 'system', content: event?.content })
      if (compaction) {
        return { prefix: 'Compacted', content: contextCompactionTokensLabel(compaction) }
      }
      return { prefix: 'Event', content: '' }
    }
    default:
      return { prefix: 'Event', content: '' }
  }
}

// --- Agent Grouping Logic ---

export function buildAgentGroups(events: MinimapEvent[]): {
  agentGroups: Map<string, AgentEventGroup>
  rootEvents: MinimapEvent[]
  hasSubAgents: boolean
  groupedChildEventIds: Set<string>
} {
  const hasSubAgents = events.some((e) => e.parentToolUseId)
  if (!hasSubAgents) {
    return {
      agentGroups: new Map(),
      rootEvents: events,
      hasSubAgents: false,
      groupedChildEventIds: new Set(),
    }
  }

  const agentGroups = new Map<string, AgentEventGroup>()
  const rootEvents: MinimapEvent[] = []
  const eventsByParent = new Map<string, MinimapEvent[]>()
  const groupedChildEventIds = new Set<string>()

  events.forEach((event) => {
    if (event.parentToolUseId) {
      const siblings = eventsByParent.get(event.parentToolUseId) || []
      siblings.push(event)
      eventsByParent.set(event.parentToolUseId, siblings)
    } else {
      rootEvents.push(event)
    }
  })

  rootEvents.forEach((event) => {
    if (event.eventType !== 'tool_call' || !event.toolId || !eventsByParent.has(event.toolId)) {
      return
    }

    if (!isAgentToolName(event.toolName)) {
      return
    }

    const subEvents = eventsByParent.get(event.toolId)!
    const toolCalls = subEvents.filter((e) => e.eventType === 'tool_call')

    for (const subEvent of subEvents) {
      groupedChildEventIds.add(subEvent.id)
    }

    agentGroups.set(event.toolId, {
      parentAgent: event,
      subAgentEvents: subEvents,
      toolCallCount: toolCalls.length,
      hasPendingApproval: subEvents.some((e) => e.approvalStatus === 'pending'),
    })
  })

  return { agentGroups, rootEvents, hasSubAgents: true, groupedChildEventIds }
}

export function isMinimapRowFocused(
  event: MinimapEvent,
  focusedEventId: string | null,
  agentGroups: Map<string, AgentEventGroup>,
): boolean {
  if (focusedEventId === null) return false
  if (event.id === focusedEventId) return true
  const agentGroup = event.toolId ? agentGroups.get(event.toolId) : undefined
  return agentGroup?.subAgentEvents.some((subEvent) => subEvent.id === focusedEventId) ?? false
}

export function getVisibleMinimapEvents(events: MinimapEvent[], maxEventIndex?: number): MinimapEvent[] {
  const filteredEvents = maxEventIndex === undefined ? events : events.slice(0, maxEventIndex)
  const { agentGroups, rootEvents, hasSubAgents, groupedChildEventIds } = buildAgentGroups(filteredEvents)
  const nonResultEvents = filteredEvents.filter((event) => event.eventType !== 'tool_result')
  if (!hasSubAgents) return nonResultEvents

  const rootNonResults = rootEvents.filter((event) => event.eventType !== 'tool_result')
  if (agentGroups.size === 0) return nonResultEvents

  const orphanChildEvents = nonResultEvents.filter(
    (event) => event.parentToolUseId && !groupedChildEventIds.has(event.id),
  )
  if (orphanChildEvents.length === 0) return rootNonResults

  const visibleEventIds = new Set<string>([
    ...rootNonResults.map((event) => event.id),
    ...orphanChildEvents.map((event) => event.id),
  ])
  return nonResultEvents.filter((event) => visibleEventIds.has(event.id))
}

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

// Draw it as `VerticalMinimap(h, { props, onEmit: { Picked: ({ eventId }) => Msg } })`.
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
