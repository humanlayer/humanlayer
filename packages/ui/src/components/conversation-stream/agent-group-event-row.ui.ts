import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { Badge } from '../badge.ui'
import { AgentPreview } from './agent-preview.ui'
import { ConversationEventRow } from './conversation-event-row.ui'
import { EventIcon } from './event-icon.ui'
import { AssistantMessageContent } from './message-content/assistant-message-content.ui'
import type { AgentEventGroup, ConversationEvent } from './types'

// The React row took the row callbacks. Whether each was given is a boolean prop (`canApprove` is `onApprove && onStartDeny`), and the callbacks are the events the parent maps back.
// `shouldIgnoreMouseEvent` is not a prop: the parent gates `EnteredPointer` and `LeftPointer` on it, as it does for a lone row.
export const AgentGroupEventRowProps = Schema.Struct({
  group: opaque<AgentEventGroup>(),
  isExpanded: Schema.Boolean,
  toolResultsByKey: Schema.optional(opaque<Record<string, ConversationEvent>>()),
  isFocused: Schema.optional(Schema.Boolean),
  focusedEventId: Schema.optional(Schema.NullOr(Schema.String)),
  approvingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
  denyingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
  workingDir: Schema.optional(Schema.String),
  fileSnapshots: Schema.optional(opaque<Record<string, string>>()),
  canRequestModal: Schema.optional(Schema.Boolean),
  canOpenFile: Schema.optional(Schema.Boolean),
  canApprove: Schema.optional(Schema.Boolean),
  canCancelDeny: Schema.optional(Schema.Boolean),
  canSubmitDeny: Schema.optional(Schema.Boolean),
  canCopy: Schema.optional(Schema.Boolean),
  hasDenyFeedback: Schema.optional(Schema.Boolean),
  isApprovalActionsHidden: Schema.optional(Schema.Boolean),
})

export const AgentGroupEventRowEvents = UiSchema.TaggedEnum({
  RequestedToggle: {},
  EnteredPointer: { eventId: Schema.String },
  LeftPointer: {},
  RequestedModal: { toolCall: opaque<ConversationEvent>(), toolResult: Schema.optional(opaque<ConversationEvent>()) },
  RequestedApprove: { approvalId: Schema.String },
  RequestedStartDeny: { approvalId: Schema.String },
  RequestedCancelDeny: {},
  RequestedSubmitDeny: {},
  RequestedOpenFile: { filePath: Schema.String },
  RequestedCopy: { content: Schema.String },
})

const AgentGroupEventRowMessage = UiSchema.TaggedEnum({
  ClickedHeader: {},
  EnteredRow: { eventId: Schema.String },
  LeftRow: {},
  RequestedModalRow: { toolCall: opaque<ConversationEvent>(), toolResult: Schema.optional(opaque<ConversationEvent>()) },
  RequestedApproveRow: { approvalId: Schema.String },
  RequestedStartDenyRow: { approvalId: Schema.String },
  RequestedCancelDenyRow: {},
  RequestedSubmitDenyRow: {},
  RequestedOpenFileRow: { filePath: Schema.String },
  RequestedCopyRow: { content: Schema.String },
})

// Parse task input for display
const agentDisplayOf = (parentAgent: ConversationEvent) => {
  let displayName = 'Agent'
  let description = ''
  let isNamedSubagent = false
  try {
    const agentInput = JSON.parse(parentAgent.toolInputJson || '{}')
    displayName = agentInput.subagent_type || 'Agent'
    description = agentInput.description || ''
    isNamedSubagent = !!agentInput.subagent_type
  } catch {
    // Ignore parse errors
  }
  return { displayName, description, isNamedSubagent }
}

// The port of `AgentGroupEventRow`, drawn as `AgentGroupEventRow(h, { key: event.id, props, onEmit })`. The React props `onToggle`, `onFocusChange`, `onRequestModal`, `onOpenFile`, `onApprove`, `onStartDeny`,
// `onCancelDeny`, `onSubmitDeny` and `onCopy` are the events. A pointer over a sub-event is `EnteredPointer({ eventId })` and `LeftPointer`, which the parent maps to `onFocusChange(eventId | null, 'mouse')` after asking `shouldIgnoreMouseEvent`.
// The header click cannot stop the click reaching an ancestor (the kit has no `stopPropagation`).
export const AgentGroupEventRow = Html.component({
  name: 'UiAgentGroupEventRow',
  props: AgentGroupEventRowProps,
  model: Schema.Struct({}),
  message: AgentGroupEventRowMessage,
  events: AgentGroupEventRowEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedHeader: ($) => $.emit(AgentGroupEventRowEvents.RequestedToggle()),
    EnteredRow: ($, { eventId }) => $.emit(AgentGroupEventRowEvents.EnteredPointer({ eventId })),
    LeftRow: ($) => $.emit(AgentGroupEventRowEvents.LeftPointer()),
    RequestedModalRow: ($, { toolCall, toolResult }) =>
      $.emit(AgentGroupEventRowEvents.RequestedModal({ toolCall, toolResult })),
    RequestedApproveRow: ($, { approvalId }) => $.emit(AgentGroupEventRowEvents.RequestedApprove({ approvalId })),
    RequestedStartDenyRow: ($, { approvalId }) => $.emit(AgentGroupEventRowEvents.RequestedStartDeny({ approvalId })),
    RequestedCancelDenyRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedCancelDeny()),
    RequestedSubmitDenyRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedSubmitDeny()),
    RequestedOpenFileRow: ($, { filePath }) => $.emit(AgentGroupEventRowEvents.RequestedOpenFile({ filePath })),
    RequestedCopyRow: ($, { content }) => $.emit(AgentGroupEventRowEvents.RequestedCopy({ content })),
  },
  view: (h) => {
    const props = h.props
    const { group, isExpanded, isFocused, focusedEventId, approvingApprovalId, denyingApprovalId } = props
    const toolResultsByKey = props.toolResultsByKey ?? {}
    const { parentAgent, subAgentEvents, toolCallCount, latestEvent, hasPendingApproval, finalResponse } = group
    const { displayName, description, isNamedSubagent } = agentDisplayOf(parentAgent)

    const collapsedPreview = () => {
      if (isExpanded || toolCallCount <= 0) {
        return null
      }
      // Get all tool calls to show their names and arguments
      const toolCalls = subAgentEvents.filter((e) => e.eventType === 'tool_call')
      const latestToolCall = toolCalls[toolCalls.length - 1]
      // If we don't have a latest tool call but have a latestEvent, use it as fallback
      const eventToShow = latestToolCall || latestEvent
      return eventToShow ? AgentPreview(h, { latestEvent: eventToShow, toolCallCount }) : null
    }

    const header = h.div
      .class(
        'flex items-start gap-2 p-4 cursor-pointer transition-colors duration-200',
        isFocused
          ? 'border-l-2 border-l-[var(--terminal-accent)] bg-accent/10'
          : 'border-l-2 border-l-transparent hover:bg-muted/10',
      )
      .attrs({ role: 'button', 'aria-expanded': String(isExpanded), 'data-event-id': parentAgent.id })
      .on('click', AgentGroupEventRowMessage.ClickedHeader())
      .children(
        Icon(h, 'ChevronDown', ChevronDown, {
          class: isExpanded ? 'w-4 h-4 mt-0.5 transition-transform' : 'w-4 h-4 mt-0.5 transition-transform -rotate-90',
        }),
        EventIcon(h, {
          type: parentAgent.eventType,
          toolName: parentAgent.toolName,
          isCompleted: parentAgent.isCompleted,
          isNamedSubagent,
          size: 'md',
        }),
        h.div
          .class('flex-1 min-w-0')
          .children(
            h.div
              .class('flex items-center gap-2')
              .children(
                h.span.class('text-sm font-medium text-[var(--terminal-accent)]').children(displayName),
                description ? h.span.class('text-sm text-muted-foreground truncate').children(description) : null,
              ),
            // Status badges
            hasPendingApproval
              ? h.div
                  .class('flex items-center gap-2 mt-1')
                  .children(
                    Badge(h, {
                      variant: 'outline',
                      class: 'text-[var(--terminal-warning)] border-[var(--terminal-warning)]/50 text-xs',
                    }).children('pending'),
                  )
              : null,
            // Collapsed preview - show all tool calls with their arguments
            collapsedPreview(),
          ),
        h.div
          .class('text-xs text-muted-foreground/60')
          .children(parentAgent.createdAt ? new Date(parentAgent.createdAt).toLocaleTimeString() : null),
      )

    const rows = subAgentEvents
      .filter((e) => e.eventType !== 'tool_result')
      .map((subEvent, index) =>
        ConversationEventRow(h, {
          key: subEvent.id,
          props: {
            event: subEvent,
            toolResult: subEvent.toolId ? toolResultsByKey[subEvent.toolId] : undefined,
            isLast: index === subAgentEvents.length - 1,
            isGroupItem: true,
            isFocused: focusedEventId === subEvent.id,
            workingDir: props.workingDir,
            fileSnapshots: props.fileSnapshots,
            canRequestModal: props.canRequestModal,
            canOpenFile: props.canOpenFile,
            canApprove: props.canApprove,
            canCancelDeny: props.canCancelDeny,
            canSubmitDeny: props.canSubmitDeny,
            canCopy: props.canCopy,
            hasDenyFeedback: props.hasDenyFeedback,
            isApprovalActionsHidden: props.isApprovalActionsHidden,
            isApproving: approvingApprovalId === subEvent.approvalId,
            isDenying: denyingApprovalId === subEvent.approvalId,
          },
          onEmit: {
            RequestedModal: () =>
              AgentGroupEventRowMessage.RequestedModalRow({
                toolCall: subEvent,
                toolResult: subEvent.toolId ? toolResultsByKey[subEvent.toolId] : undefined,
              }),
            EnteredPointer: () => AgentGroupEventRowMessage.EnteredRow({ eventId: subEvent.id }),
            LeftPointer: () => AgentGroupEventRowMessage.LeftRow(),
            RequestedApprove: ({ approvalId }) => AgentGroupEventRowMessage.RequestedApproveRow({ approvalId }),
            RequestedStartDeny: ({ approvalId }) => AgentGroupEventRowMessage.RequestedStartDenyRow({ approvalId }),
            RequestedCancelDeny: () => AgentGroupEventRowMessage.RequestedCancelDenyRow(),
            RequestedSubmitDeny: () => AgentGroupEventRowMessage.RequestedSubmitDenyRow(),
            RequestedOpenFile: ({ filePath }) => AgentGroupEventRowMessage.RequestedOpenFileRow({ filePath }),
            RequestedCopy: ({ content }) => AgentGroupEventRowMessage.RequestedCopyRow({ content }),
          },
        }),
      )

    return h.div
      .class('border-b last:border-b-0')
      .children(
        header,
        // Expanded children
        isExpanded
          ? h.div
              .class('ml-6 border-l-2 border-muted/20')
              .children(
                rows,
                // Final assistant response
                finalResponse
                  ? h.div
                      .class('flex items-start gap-2 p-4 border-t border-muted/10')
                      .children(
                        EventIcon(h, { type: 'message', role: 'assistant', size: 'md' }),
                        h.div
                          .class('flex-1 min-w-0')
                          .children(AssistantMessageContent(h, { content: finalResponse })),
                      )
                  : null,
              )
          : null,
      )
  },
})
