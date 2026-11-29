import type { FC } from 'react'
import { Island } from '../effect-ui/Island'
import { isAgentToolName, normalizeToolName } from '../lib/tool-names'
import { contextCompactionTokensLabel, parseContextCompaction } from './conversation-stream/utils/context-compaction'
import { formatFilePath } from './conversation-stream/utils/formatters'
import type { EventType, EventRole } from './event-icon'

import { VerticalMinimap as VerticalMinimapUi } from './vertical-minimap.ui'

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

export interface EventTextParts {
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

// --- Main VerticalMinimap Component ---

export interface VerticalMinimapProps {
  events: MinimapEvent[]
  workingDirectory?: string
  focusedEventId: string | null
  onEventClick?: (eventId: string) => void
  isRunning?: boolean
  maxEventIndex?: number
  className?: string
  virtualized?: boolean
}

export const VerticalMinimap: FC<VerticalMinimapProps> = ({
  events,
  workingDirectory,
  focusedEventId,
  onEventClick,
  isRunning,
  maxEventIndex,
  className,
  virtualized,
}) => (
  <Island
    component={VerticalMinimapUi}
    props={{ events, workingDirectory, focusedEventId, isRunning, maxEventIndex, className, virtualized }}
    onEmit={(event) => onEventClick?.(event.eventId)}
  />
)
