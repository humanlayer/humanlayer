import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { AgentGroupEventRow } from './agent-group-event-row.ui'
import { ConversationEventRow } from './conversation-event-row.ui'
import type { AgentEventGroup, ConversationEvent } from './types'

// The React stream took callbacks. Whether each one was given is a boolean prop (`canApprove` is `onApprove && onStartDeny`), and the callbacks are the events the parent maps back.
// `onDeny` was never used by a row, so it has no event. `onFocusChange(id, 'mouse')` is `EnteredPointer({ eventId })` and `LeftPointer()` (`onFocusChange(null, 'mouse')`), after `shouldIgnoreMouseEvent`.
export const ConversationStreamProps = Schema.Struct({
  events: opaque<ConversationEvent[]>(),
  agentGroups: Schema.optional(opaque<Map<string, AgentEventGroup>>()),
  toolResultsByKey: Schema.optional(opaque<Record<string, ConversationEvent>>()),
  workingDir: Schema.optional(Schema.String),
  focusedEventId: Schema.optional(Schema.NullOr(Schema.String)),
  // Read when a pointer enters or leaves a row, not while drawing.
  shouldIgnoreMouseEvent: Schema.optional(opaque<() => boolean>()),
  expandedAgents: Schema.optional(opaque<Set<string>>()),
  canRequestModal: Schema.optional(Schema.Boolean),
  canOpenFile: Schema.optional(Schema.Boolean),
  canApprove: Schema.optional(Schema.Boolean),
  canCancelDeny: Schema.optional(Schema.Boolean),
  canSubmitDeny: Schema.optional(Schema.Boolean),
  canCopy: Schema.optional(Schema.Boolean),
  approvingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
  denyingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
  /** Whether there's text in the denial feedback input (enables DENY button) */
  hasDenyFeedback: Schema.optional(Schema.Boolean),
  className: Schema.optional(Schema.String),
})

export const ConversationStreamEvents = UiSchema.TaggedEnum({
  EnteredPointer: { eventId: Schema.String },
  LeftPointer: {},
  RequestedToggleAgentGroup: { agentId: Schema.String },
  RequestedModal: { toolCall: opaque<ConversationEvent>(), toolResult: Schema.optional(opaque<ConversationEvent>()) },
  RequestedOpenFile: { filePath: Schema.String },
  RequestedApprove: { approvalId: Schema.String },
  RequestedStartDeny: { approvalId: Schema.String },
  RequestedCancelDeny: {},
  RequestedSubmitDeny: {},
  RequestedCopy: { content: Schema.String },
})

const ConversationStreamMessage = UiSchema.TaggedEnum({
  EnteredRow: { eventId: Schema.String },
  LeftRow: {},
  CompletedGatePointer: { eventId: Schema.NullOr(Schema.String), ignored: Schema.Boolean },
  ToggledAgentGroupRow: { agentId: Schema.String },
  RequestedModalRow: { toolCall: opaque<ConversationEvent>(), toolResult: Schema.optional(opaque<ConversationEvent>()) },
  RequestedOpenFileRow: { filePath: Schema.String },
  RequestedApproveRow: { approvalId: Schema.String },
  RequestedStartDenyRow: { approvalId: Schema.String },
  RequestedCancelDenyRow: {},
  RequestedSubmitDenyRow: {},
  RequestedCopyRow: { content: Schema.String },
})

// `shouldIgnoreMouseEvent` reads outside state, so it runs in a Command and its answer is the message.
const GatePointer = Command.make(
  'ui/GateConversationStreamPointer',
  {
    args: {
      shouldIgnore: Schema.optional(opaque<() => boolean>()),
      eventId: Schema.NullOr(Schema.String),
    },
  },
  ({ shouldIgnore, eventId }) =>
    Effect.sync(() =>
      ConversationStreamMessage.CompletedGatePointer({ eventId, ignored: shouldIgnore?.() === true }),
    ),
)

// Draw it as `ConversationStream(h, { props, onEmit })`. The stream owns no state: the focus, the expanded agents and the approval ids are props.
export const ConversationStream = Html.component({
  name: 'UiConversationStream',
  props: ConversationStreamProps,
  model: Schema.Struct({}),
  message: ConversationStreamMessage,
  events: ConversationStreamEvents,
}).make({
  init: () => ({}),
  update: {
    EnteredRow: ($, { eventId }) =>
      $.run(GatePointer.make({ shouldIgnore: $.props.shouldIgnoreMouseEvent, eventId })),
    LeftRow: ($) => $.run(GatePointer.make({ shouldIgnore: $.props.shouldIgnoreMouseEvent, eventId: null })),
    CompletedGatePointer: ($, { eventId, ignored }) => {
      if (ignored) {
        return $.model
      }
      return eventId === null
        ? $.emit(ConversationStreamEvents.LeftPointer())
        : $.emit(ConversationStreamEvents.EnteredPointer({ eventId }))
    },
    ToggledAgentGroupRow: ($, { agentId }) => $.emit(ConversationStreamEvents.RequestedToggleAgentGroup({ agentId })),
    RequestedModalRow: ($, { toolCall, toolResult }) =>
      $.emit(ConversationStreamEvents.RequestedModal({ toolCall, toolResult })),
    RequestedOpenFileRow: ($, { filePath }) => $.emit(ConversationStreamEvents.RequestedOpenFile({ filePath })),
    RequestedApproveRow: ($, { approvalId }) => $.emit(ConversationStreamEvents.RequestedApprove({ approvalId })),
    RequestedStartDenyRow: ($, { approvalId }) => $.emit(ConversationStreamEvents.RequestedStartDeny({ approvalId })),
    RequestedCancelDenyRow: ($) => $.emit(ConversationStreamEvents.RequestedCancelDeny()),
    RequestedSubmitDenyRow: ($) => $.emit(ConversationStreamEvents.RequestedSubmitDeny()),
    RequestedCopyRow: ($, { content }) => $.emit(ConversationStreamEvents.RequestedCopy({ content })),
  },
  view: (h) => {
    const props = h.props
    const agentGroups = props.agentGroups ?? new Map<string, AgentEventGroup>()
    const toolResultsByKey = props.toolResultsByKey ?? {}
    const expandedAgents = props.expandedAgents ?? new Set<string>()
    const hasDenyFeedback = props.hasDenyFeedback ?? false

    // Filter out tool results (they're matched inline) and get root events
    const hasSubAgents = agentGroups.size > 0
    const rootEvents = hasSubAgents
      ? props.events.filter((e) => !e.parentToolUseId && e.eventType !== 'tool_result')
      : props.events.filter((e) => e.eventType !== 'tool_result')

    const rows = rootEvents.map((event, index) => {
      const toolId = event.toolId
      const agentGroup = toolId ? agentGroups.get(toolId) : undefined

      if (agentGroup && toolId) {
        return AgentGroupEventRow(h, {
          key: event.id,
          props: {
            group: agentGroup,
            isExpanded: expandedAgents.has(toolId),
            toolResultsByKey,
            isFocused: props.focusedEventId === event.id,
            focusedEventId: props.focusedEventId,
            approvingApprovalId: props.approvingApprovalId,
            denyingApprovalId: props.denyingApprovalId,
            workingDir: props.workingDir,
            canRequestModal: props.canRequestModal,
            canOpenFile: props.canOpenFile,
            canApprove: props.canApprove,
            canCancelDeny: props.canCancelDeny,
            canSubmitDeny: props.canSubmitDeny,
            canCopy: props.canCopy,
            hasDenyFeedback,
          },
          onEmit: {
            RequestedToggle: () => ConversationStreamMessage.ToggledAgentGroupRow({ agentId: toolId }),
            EnteredPointer: ({ eventId }) => ConversationStreamMessage.EnteredRow({ eventId }),
            LeftPointer: () => ConversationStreamMessage.LeftRow(),
            RequestedModal: ({ toolCall, toolResult }) =>
              ConversationStreamMessage.RequestedModalRow({ toolCall, toolResult }),
            RequestedApprove: ({ approvalId }) => ConversationStreamMessage.RequestedApproveRow({ approvalId }),
            RequestedStartDeny: ({ approvalId }) => ConversationStreamMessage.RequestedStartDenyRow({ approvalId }),
            RequestedCancelDeny: () => ConversationStreamMessage.RequestedCancelDenyRow(),
            RequestedSubmitDeny: () => ConversationStreamMessage.RequestedSubmitDenyRow(),
            RequestedOpenFile: ({ filePath }) => ConversationStreamMessage.RequestedOpenFileRow({ filePath }),
            RequestedCopy: ({ content }) => ConversationStreamMessage.RequestedCopyRow({ content }),
          },
        })
      }

      return ConversationEventRow(h, {
        key: event.id,
        props: {
          event,
          toolResult: toolId ? toolResultsByKey[toolId] : undefined,
          isFocused: props.focusedEventId === event.id,
          isLast: index === rootEvents.length - 1,
          workingDir: props.workingDir,
          canRequestModal: props.canRequestModal,
          canOpenFile: props.canOpenFile,
          canApprove: props.canApprove,
          canCancelDeny: props.canCancelDeny,
          canSubmitDeny: props.canSubmitDeny,
          canCopy: props.canCopy,
          isApproving: props.approvingApprovalId === event.approvalId,
          isDenying: props.denyingApprovalId === event.approvalId,
          hasDenyFeedback,
        },
        onEmit: {
          RequestedModal: () =>
            ConversationStreamMessage.RequestedModalRow({
              toolCall: event,
              toolResult: toolId ? toolResultsByKey[toolId] : undefined,
            }),
          EnteredPointer: () => ConversationStreamMessage.EnteredRow({ eventId: event.id }),
          LeftPointer: () => ConversationStreamMessage.LeftRow(),
          RequestedApprove: ({ approvalId }) => ConversationStreamMessage.RequestedApproveRow({ approvalId }),
          RequestedStartDeny: ({ approvalId }) => ConversationStreamMessage.RequestedStartDenyRow({ approvalId }),
          RequestedCancelDeny: () => ConversationStreamMessage.RequestedCancelDenyRow(),
          RequestedSubmitDeny: () => ConversationStreamMessage.RequestedSubmitDenyRow(),
          RequestedOpenFile: ({ filePath }) => ConversationStreamMessage.RequestedOpenFileRow({ filePath }),
          RequestedCopy: ({ content }) => ConversationStreamMessage.RequestedCopyRow({ content }),
        },
      })
    })

    return h.div
      .class(cn('flex flex-col overflow-y-auto', props.className))
      .attr('data-conversation-container', 'true')
      .children(rows)
  },
})
