import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Copy } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { RPI_SKILL_BY_NAME } from '../../constants/rpi-skills'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { getLabelColor } from '../session-label-badge.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'
import { ApprovalWrapper } from './approval-wrapper.ui'
import { EventIcon } from './event-icon.ui'
import { AssistantMessageContent } from './message-content/assistant-message-content.ui'
import { UnknownMessageContent } from './message-content/unknown-message-content.ui'
import { UserMessageContent } from './message-content/user-message-content.ui'
import { ApplyPatchToolCallContent } from './tool-content/apply-patch-tool-call-content.ui'
import { BashOutputToolCallContent } from './tool-content/bash-output-tool-call-content.ui'
import { BashToolCallContent } from './tool-content/bash-tool-call-content.ui'
import { CommentGetToolCallContent } from './tool-content/comment-get-tool-call-content.ui'
import { CommentReplyToolCallContent } from './tool-content/comment-reply-tool-call-content.ui'
import { CommentResolveToolCallContent } from './tool-content/comment-resolve-tool-call-content.ui'
import { EditToolCallContent } from './tool-content/edit-tool-call-content.ui'
import { ExitPlanModeToolCallContent } from './tool-content/exit-plan-mode-tool-call-content.ui'
import { GlobToolCallContent } from './tool-content/glob-tool-call-content.ui'
import { GrepToolCallContent } from './tool-content/grep-tool-call-content.ui'
import { LSToolCallContent } from './tool-content/ls-tool-call-content.ui'
import { MCPToolCallContent } from './tool-content/mcp-tool-call-content.ui'
import { MultiEditToolCallContent } from './tool-content/multi-edit-tool-call-content.ui'
import { NotebookEditToolCallContent } from './tool-content/notebook-edit-tool-call-content.ui'
import { NotebookReadToolCallContent } from './tool-content/notebook-read-tool-call-content.ui'
import { ReadToolCallContent } from './tool-content/read-tool-call-content.ui'
import { RpiSkillToolCallContent } from './tool-content/rpi-skill-tool-call-content.ui'
import { TaskToolCallContent } from './tool-content/task-tool-call-content.ui'
import { TodoWriteToolCallContent } from './tool-content/todo-write-tool-call-content.ui'
import { UnknownToolCallContent } from './tool-content/unknown-tool-call-content.ui'
import { WebFetchToolCallContent } from './tool-content/web-fetch-tool-call-content.ui'
import { WebSearchToolCallContent } from './tool-content/web-search-tool-call-content.ui'
import { WriteToolCallContent } from './tool-content/write-tool-call-content.ui'
import type { CommentGetToolInput } from './tool-content/comment-get-tool-call-content.ui'
import type { CommentReplyToolInput } from './tool-content/comment-reply-tool-call-content.ui'
import type { CommentResolveToolInput } from './tool-content/comment-resolve-tool-call-content.ui'
import {
  type ApplyPatchToolInput,
  type BashToolInput,
  type ConversationEvent,
  type EditToolInput,
  type ExitPlanModeToolInput,
  type GlobToolInput,
  type GrepToolInput,
  type LSToolInput,
  type MultiEditToolInput,
  type NotebookEditToolInput,
  type NotebookReadToolInput,
  normalizeSkillToolInput,
  type ReadToolInput,
  type TaskToolInput,
  isAgentToolName,
  type TodoWriteToolInput,
  type WebFetchToolInput,
  type WebSearchToolInput,
  type WriteToolInput,
  parseToolInput,
} from './types'
import { parseMcpTextContent, parseMcpToolName } from './utils/formatters'

// The React row took callbacks. Whether each one was given is a boolean prop (`canApprove` is `onApprove && onStartDeny`),
// and the callbacks themselves are the events the parent maps back to them.
export const ConversationEventRowProps = Schema.Struct({
  event: opaque<ConversationEvent>(),
  toolResult: Schema.optional(opaque<ConversationEvent>()),
  isFocused: Schema.optional(Schema.Boolean),
  isLast: Schema.optional(Schema.Boolean),
  isGroupItem: Schema.optional(Schema.Boolean),
  workingDir: Schema.optional(Schema.String),
  fileSnapshots: Schema.optional(opaque<Record<string, string>>()),
  canRequestModal: Schema.optional(Schema.Boolean),
  canOpenFile: Schema.optional(Schema.Boolean),
  canApprove: Schema.optional(Schema.Boolean),
  canCancelDeny: Schema.optional(Schema.Boolean),
  canSubmitDeny: Schema.optional(Schema.Boolean),
  canCopy: Schema.optional(Schema.Boolean),
  isApproving: Schema.optional(Schema.Boolean),
  isDenying: Schema.optional(Schema.Boolean),
  hasDenyFeedback: Schema.optional(Schema.Boolean),
  isApprovalActionsHidden: Schema.optional(Schema.Boolean),
})

const ConversationEventRowMessage = UiSchema.TaggedEnum({
  ClickedRow: {},
  EnteredRow: {},
  LeftRow: {},
  ClickedApprove: {},
  ClickedStartDeny: {},
  ClickedCancelDeny: {},
  ClickedSubmitDeny: {},
  ClickedOpenFile: { filePath: Schema.String },
  ClickedCopy: {},
})

type Msg = Schema.Schema.Type<typeof ConversationEventRowMessage>

// The modal request carries nothing: the parent already holds the event and its result.
export const ConversationEventRowEvents = UiSchema.TaggedEnum({
  RequestedModal: {},
  EnteredPointer: {},
  LeftPointer: {},
  RequestedApprove: { approvalId: Schema.String },
  RequestedStartDeny: { approvalId: Schema.String },
  RequestedCancelDeny: {},
  RequestedSubmitDeny: {},
  RequestedOpenFile: { filePath: Schema.String },
  RequestedCopy: { content: Schema.String },
})

type RowProps = Schema.Schema.Type<typeof ConversationEventRowProps>

const isNamedSubagentOf = (event: ConversationEvent): boolean => {
  if (!isAgentToolName(event.toolName)) {
    return false
  }
  try {
    const agentInput = JSON.parse(event.toolInputJson || '{}')
    return !!agentInput.subagent_type
  } catch {
    return false
  }
}

const rpiSkillOf = (event: ConversationEvent) => {
  const skillInput = normalizeSkillToolInput(parseToolInput<unknown>(event.toolInputJson))
  if (!skillInput) {
    return undefined
  }
  const rpiSkill = RPI_SKILL_BY_NAME.get(skillInput.skill)
  return rpiSkill ? { skillInput, color: getLabelColor(rpiSkill.label.name) } : undefined
}

const mcpContent = (h: Html.H<Msg>, event: ConversationEvent, shared: SharedToolProps, toolName: string) => {
  const { method } = parseMcpToolName(toolName)
  const { approvalStatus, isCompleted, isFocused, isGroupItem } = shared
  const toolResultContent = parseMcpTextContent(shared.toolResultContent)
  const common = { approvalStatus, isCompleted, toolResultContent, isFocused, isGroupItem }
  if (method === 'update_artifact_comments') {
    const resolveInput = parseToolInput<CommentResolveToolInput>(event.toolInputJson)
    if (resolveInput) {
      return CommentResolveToolCallContent(h, { toolInput: resolveInput, ...common })
    }
  } else if (method === 'reply_to_artifact_comment') {
    const replyInput = parseToolInput<CommentReplyToolInput>(event.toolInputJson)
    if (replyInput) {
      return CommentReplyToolCallContent(h, { toolInput: replyInput, ...common })
    }
  } else if (method === 'get_artifact_comments') {
    const getInput = parseToolInput<CommentGetToolInput>(event.toolInputJson)
    if (getInput) {
      return CommentGetToolCallContent(h, { toolInput: getInput, ...common })
    }
  }
  // Fall through to the generic MCP renderer if no specific renderer matched
  const mcpInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
  return MCPToolCallContent(h, {
    toolName,
    toolInput: mcpInput || {},
    approvalStatus,
    isCompleted,
    toolResultContent: shared.toolResultContent,
    isFocused,
    isGroupItem,
  })
}

interface SharedToolProps {
  readonly approvalStatus: ConversationEvent['approvalStatus']
  readonly isCompleted: boolean | undefined
  readonly toolResultContent: string | undefined
  readonly isFocused: boolean
  readonly isGroupItem: boolean
}

// Normalize tool name for case-insensitive, underscore-insensitive matching
// Claude Code uses PascalCase (Bash), CodeLayer uses lowercase/snake_case (bash, web_search)
const toolCallContent = (h: Html.H<Msg>, props: RowProps, skill: ReturnType<typeof rpiSkillOf>) => {
  const { event, toolResult, workingDir, fileSnapshots, canOpenFile = false } = props
  const { isFocused = false, isGroupItem = false } = props
  const toolResultContent = toolResult?.toolResultContent
  const normalizedToolName = event.toolName?.toLowerCase().replace(/_/g, '')
  const shared = { approvalStatus: event.approvalStatus, isCompleted: event.isCompleted, toolResultContent, isFocused, isGroupItem }
  const onOpenFile = canOpenFile ? (filePath: string): Msg => ConversationEventRowMessage.ClickedOpenFile({ filePath }) : undefined

  switch (normalizedToolName) {
    case 'bash': {
      const bashInput = parseToolInput<BashToolInput>(event.toolInputJson)
      return bashInput ? BashToolCallContent(h, { props: { toolInput: bashInput, ...shared } }) : null
    }
    case 'applypatch': {
      const applyPatchInput = parseToolInput<ApplyPatchToolInput>(event.toolInputJson)
      return applyPatchInput
        ? ApplyPatchToolCallContent(h, { toolInput: applyPatchInput, ...shared, workingDir, onOpenFile })
        : null
    }
    case 'bashoutput': {
      const bashOutputInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
      return BashOutputToolCallContent(h, {
        toolInput: bashOutputInput || {},
        isCompleted: event.isCompleted,
        toolResultContent,
        isFocused,
        isGroupItem,
      })
    }
    case 'read': {
      const readInput = parseToolInput<ReadToolInput>(event.toolInputJson)
      return readInput ? ReadToolCallContent(h, { toolInput: readInput, ...shared, workingDir, onOpenFile }) : null
    }
    case 'write': {
      const writeInput = parseToolInput<WriteToolInput>(event.toolInputJson)
      return writeInput
        ? WriteToolCallContent(h, {
            toolInput: writeInput,
            ...shared,
            workingDir,
            fileSnapshot: fileSnapshots?.[writeInput.file_path],
            onOpenFile,
          })
        : null
    }
    case 'edit': {
      const editInput = parseToolInput<EditToolInput>(event.toolInputJson)
      return editInput ? EditToolCallContent(h, { toolInput: editInput, ...shared, workingDir, onOpenFile }) : null
    }
    case 'multiedit': {
      const multiEditInput = parseToolInput<MultiEditToolInput>(event.toolInputJson)
      return multiEditInput
        ? MultiEditToolCallContent(h, { toolInput: multiEditInput, ...shared, workingDir, onOpenFile })
        : null
    }
    case 'grep': {
      const grepInput = parseToolInput<GrepToolInput>(event.toolInputJson)
      return grepInput ? GrepToolCallContent(h, { toolInput: grepInput, ...shared }) : null
    }
    case 'glob': {
      const globInput = parseToolInput<GlobToolInput>(event.toolInputJson)
      return globInput ? GlobToolCallContent(h, { toolInput: globInput, ...shared }) : null
    }
    case 'ls':
    case 'list': {
      const lsInput = parseToolInput<LSToolInput>(event.toolInputJson)
      return lsInput ? LSToolCallContent(h, { toolInput: lsInput, ...shared }) : null
    }
    case 'agent':
    case 'task': {
      const agentInput = parseToolInput<TaskToolInput>(event.toolInputJson)
      return agentInput ? TaskToolCallContent(h, { toolInput: agentInput, ...shared }) : null
    }
    case 'todowrite': {
      const todoInput = parseToolInput<TodoWriteToolInput>(event.toolInputJson)
      return todoInput ? TodoWriteToolCallContent(h, { toolInput: todoInput, ...shared }) : null
    }
    case 'websearch': {
      const webSearchInput = parseToolInput<WebSearchToolInput>(event.toolInputJson)
      return webSearchInput ? WebSearchToolCallContent(h, { toolInput: webSearchInput, ...shared }) : null
    }
    case 'webfetch': {
      const webFetchInput = parseToolInput<WebFetchToolInput>(event.toolInputJson)
      return webFetchInput ? WebFetchToolCallContent(h, { toolInput: webFetchInput, ...shared }) : null
    }
    case 'notebookread': {
      const notebookReadInput = parseToolInput<NotebookReadToolInput>(event.toolInputJson)
      return notebookReadInput ? NotebookReadToolCallContent(h, { toolInput: notebookReadInput, ...shared }) : null
    }
    case 'notebookedit': {
      const notebookEditInput = parseToolInput<NotebookEditToolInput>(event.toolInputJson)
      return notebookEditInput ? NotebookEditToolCallContent(h, { toolInput: notebookEditInput, ...shared }) : null
    }
    case 'exitplanmode': {
      const exitPlanInput = parseToolInput<ExitPlanModeToolInput>(event.toolInputJson)
      return exitPlanInput
        ? ExitPlanModeToolCallContent(h, {
            toolInput: exitPlanInput,
            approvalStatus: event.approvalStatus,
            isCompleted: event.isCompleted,
            toolResultContent,
            isGroupItem,
          })
        : null
    }
    case 'skill': {
      if (skill) {
        return RpiSkillToolCallContent(h, { skillInput: skill.skillInput, color: skill.color })
      }
      // Non-RPI or unparseable: fall through to unknown
      const unknownSkillInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
      return UnknownToolCallContent(h, {
        toolName: event.toolName,
        toolInput: unknownSkillInput || undefined,
        isCompleted: event.isCompleted,
        toolResultContent,
        isFocused,
        isGroupItem,
      })
    }
    default: {
      // Handle MCP tools and unknown tools
      if (event.toolName?.startsWith('mcp__')) {
        return mcpContent(h, event, shared, event.toolName)
      }
      const unknownInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
      return UnknownToolCallContent(h, {
        toolName: event.toolName,
        toolInput: unknownInput || undefined,
        isCompleted: event.isCompleted,
        toolResultContent,
        isFocused,
        isGroupItem,
      })
    }
  }
}

const messageContent = (h: Html.H<Msg>, event: ConversationEvent, isThinking: boolean) => {
  if (event.role === 'user') {
    return UserMessageContent(h, { content: event.content || '' })
  }
  if (event.role === 'assistant') {
    return AssistantMessageContent(h, { content: event.content || '', isThinking })
  }
  return UnknownMessageContent(h)
}

const copyButton = (h: Html.H<Msg>) =>
  Tooltip(h, {
    props: {},
    view: (tooltip) =>
      TooltipTrigger(
        tooltip,
        Button(h, {
          variant: 'ghost',
          size: 'icon',
          class: 'w-6 h-6 opacity-0 group-hover:opacity-100 transition-opacity duration-200',
        }).on('click', () => ConversationEventRowMessage.ClickedCopy()),
      ).children(
        Icon(h, 'Copy', Copy, { class: 'w-3 h-3' }),
        TooltipContent(h, tooltip, {
          class: 'flex items-center gap-1.5',
          children: [h.span.children('Copy message'), KeyboardShortcut(h, { size: 'xs' }).children('y')],
        }),
      ),
  })

// The port of `ConversationEventRow`, drawn as `ConversationEventRow(h, { key: event.id, props, onEmit })`. The row is a keyed component
// because the tool contents it holds are keyed children. `ConversationEventRowEvents` are the React callbacks; the pointer events are
// `onFocusChange(event.id, 'mouse')` and `onFocusChange(null, 'mouse')`, which the parent gates on `shouldIgnoreMouseEvent`.
export const ConversationEventRow = Html.component({
  name: 'UiConversationEventRow',
  props: ConversationEventRowProps,
  model: Schema.Struct({}),
  message: ConversationEventRowMessage,
  events: ConversationEventRowEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedRow: ($) =>
      $.props.event.eventType === 'tool_call' && $.props.canRequestModal
        ? $.emit(ConversationEventRowEvents.RequestedModal())
        : $.model,
    EnteredRow: ($) => $.emit(ConversationEventRowEvents.EnteredPointer()),
    LeftRow: ($) => $.emit(ConversationEventRowEvents.LeftPointer()),
    ClickedApprove: ($) => {
      const approvalId = $.props.event.approvalId
      return approvalId === undefined ? $.model : $.emit(ConversationEventRowEvents.RequestedApprove({ approvalId }))
    },
    ClickedStartDeny: ($) => {
      const approvalId = $.props.event.approvalId
      return approvalId === undefined ? $.model : $.emit(ConversationEventRowEvents.RequestedStartDeny({ approvalId }))
    },
    ClickedCancelDeny: ($) => $.emit(ConversationEventRowEvents.RequestedCancelDeny()),
    ClickedSubmitDeny: ($) => $.emit(ConversationEventRowEvents.RequestedSubmitDeny()),
    ClickedOpenFile: ($, { filePath }) => $.emit(ConversationEventRowEvents.RequestedOpenFile({ filePath })),
    ClickedCopy: ($) => {
      const content = $.props.event.content
      return content === undefined ? $.model : $.emit(ConversationEventRowEvents.RequestedCopy({ content }))
    },
  },
  view: (h) => {
    const props = h.props
    const { event, isFocused = false, isLast = false, isGroupItem = false, canApprove = false } = props
    const isThinking = Boolean(
      event.eventType === 'thinking' || (event.role === 'assistant' && event.content?.startsWith('<thinking>')),
    )
    const isNamedSubagent = isNamedSubagentOf(event)
    const skill = event.eventType === 'tool_call' && event.toolName?.toLowerCase().replace(/_/g, '') === 'skill'
        ? rpiSkillOf(event)
        : undefined
    const skillColor = skill?.color ?? null

    // Render content based on event type
    const content = event.eventType === 'tool_call' ? toolCallContent(h, props, skill) : messageContent(h, event, isThinking)

    // Wrap in approval UI if pending
    const needsApproval = event.approvalStatus === 'pending' && event.approvalId && canApprove
    const body = needsApproval
      ? ApprovalWrapper(h, {
          approvalStatus: event.approvalStatus,
          isActionsHidden: props.isApprovalActionsHidden ?? false,
          children: [content],
          onApprove: ConversationEventRowMessage.ClickedApprove(),
          onStartDeny: ConversationEventRowMessage.ClickedStartDeny(),
          onCancelDeny: props.canCancelDeny ? ConversationEventRowMessage.ClickedCancelDeny() : undefined,
          onSubmitDeny: props.canSubmitDeny ? ConversationEventRowMessage.ClickedSubmitDeny() : undefined,
          isApproving: props.isApproving ?? false,
          isDenying: props.isDenying ?? false,
          hasDenyFeedback: props.hasDenyFeedback ?? false,
        })
      : [content]

    // Container classes
    const containerClasses = cn(
      'group p-4 transition-colors duration-200 border-l-2',
      event.eventType === 'tool_call' && props.canRequestModal && 'cursor-pointer',
      isFocused ? 'border-l-[var(--terminal-accent)] bg-accent/10' : skillColor ? '' : 'border-l-transparent',
      !isLast && 'border-b',
      isGroupItem && 'p-2 pl-4 border-b-0',
    )

    const row = h.div
      .class(containerClasses)
      .attrs({ 'data-event-id': event.id })
      .on('click', () => ConversationEventRowMessage.ClickedRow())
      .on('mouseenter', () => ConversationEventRowMessage.EnteredRow())
      .on('mouseleave', () => ConversationEventRowMessage.LeftRow())

    const styledRow =
      !isFocused && skillColor
        ? row.style({
            borderLeftColor: skillColor,
            backgroundColor: `color-mix(in srgb, ${skillColor} 15%, transparent)`,
          })
        : row

    const showCopy =
      event.eventType === 'message' &&
      (event.role === 'user' || event.role === 'assistant') &&
      event.content &&
      props.canCopy

    return styledRow.children(
      h.div
        .class('flex items-start gap-4')
        .children(
          // Left side: Icon and content
          h.div
            .class('flex-1 min-w-0')
            .children(
              h.div
                .class('flex items-baseline gap-2')
                .children(
                  h.span
                    .class(
                      cn('text-sm align-middle relative top-[1px]', isThinking ? 'text-muted-foreground' : 'text-accent'),
                    )
                    .children(
                      EventIcon(h, {
                        type: event.eventType,
                        role: event.role,
                        toolName: event.toolName,
                        isCompleted: event.isCompleted,
                        isThinking,
                        isNamedSubagent,
                        size: 'md',
                        skillColor: skillColor ?? undefined,
                      }),
                    ),
                  h.div.class('flex-1 min-w-0').children(body),
                ),
            ),
          // Right side: Copy button (for messages) and Timestamp
          h.div
            .class('flex items-center gap-2 flex-shrink-0')
            .children(
              showCopy ? copyButton(h) : null,
              h.span
                .class('text-xs text-muted-foreground/60')
                .children(event.createdAt ? new Date(event.createdAt).toLocaleTimeString() : null),
            ),
        ),
    )
  },
})
