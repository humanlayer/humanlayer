import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { ApprovalWrapper } from '../conversation-stream/approval-wrapper.ui'
import { ContextCompactionRow } from '../conversation-stream/context-compaction-row.ui'
import { AssistantMessageContent } from '../conversation-stream/message-content/assistant-message-content.ui'
import { UserMessageContent } from '../conversation-stream/message-content/user-message-content.ui'
import { ExitPlanModeToolCallContent } from '../conversation-stream/tool-content/exit-plan-mode-tool-call-content.ui'
import type { ApprovalStatus } from '../conversation-stream/types'
import type { ContextCompactionPayload } from '../conversation-stream/utils/context-compaction'

export const MessageContentDemo = Html.component({
  name: 'MessageContentDemo',
  props: Schema.Struct({
    kind: Schema.Literals(['assistant', 'thinking', 'user']),
    content: Schema.String,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.props.kind === 'user'
      ? UserMessageContent(h, { content: h.props.content })
      : AssistantMessageContent(h, { content: h.props.content, isThinking: h.props.kind === 'thinking' }),
})

export const ExitPlanDemo = Html.component({
  name: 'ExitPlanDemo',
  props: Schema.Struct({
    plan: Schema.String,
    approvalStatus: Schema.optional(opaque<ApprovalStatus>()),
    isCompleted: Schema.optional(Schema.Boolean),
    toolResultContent: Schema.optional(Schema.String),
    isGroupItem: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    ExitPlanModeToolCallContent(h, {
      toolInput: { plan: h.props.plan },
      approvalStatus: h.props.approvalStatus,
      isCompleted: h.props.isCompleted,
      toolResultContent: h.props.toolResultContent,
      isGroupItem: h.props.isGroupItem,
    }),
})

const CompactionMessage = UiSchema.TaggedEnum({ ClickedSummary: {} })

export const CompactionRowDemo = Html.component({
  name: 'CompactionRowDemo',
  props: Schema.Struct({
    payload: opaque<ContextCompactionPayload>(),
    summary: Schema.optional(Schema.String),
    isFocused: Schema.optional(Schema.Boolean),
    isEditorFocused: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ expanded: Schema.Boolean }),
  message: CompactionMessage,
}).make({
  init: () => ({ expanded: false }),
  update: { ClickedSummary: ($) => $.evolve({ expanded: !$.model.expanded }) },
  view: (h, model) =>
    ContextCompactionRow(h, {
      payload: h.props.payload,
      summary: h.props.summary,
      isFocused: h.props.isFocused,
      isEditorFocused: h.props.isEditorFocused,
      isSummaryExpanded: model.expanded,
      onToggleSummary: h.props.summary === undefined ? undefined : CompactionMessage.ClickedSummary(),
    }),
})

const ApprovalMessage = UiSchema.TaggedEnum({
  ClickedApprove: {},
  ClickedDeny: {},
  ClickedCancelDeny: {},
  ClickedSubmitDeny: {},
  ClickedApproveWithSuggestions: {},
})

export const ApprovalWrapperDemo = Html.component({
  name: 'ApprovalWrapperDemo',
  props: Schema.Struct({
    approvalStatus: Schema.optional(opaque<ApprovalStatus>()),
    isApproving: Schema.optional(Schema.Boolean),
    isDenying: Schema.optional(Schema.Boolean),
    hasDenyFeedback: Schema.optional(Schema.Boolean),
    isActionsHidden: Schema.optional(Schema.Boolean),
    suggestions: Schema.optional(opaque<unknown>()),
    withSuggestionHandler: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ clicks: Schema.Number }),
  message: ApprovalMessage,
}).make({
  init: () => ({ clicks: 0 }),
  update: {
    ClickedApprove: ($) => $.evolve({ clicks: (n) => n + 1 }),
    ClickedDeny: ($) => $.evolve({ clicks: (n) => n + 1 }),
    ClickedCancelDeny: ($) => $.evolve({ clicks: (n) => n + 1 }),
    ClickedSubmitDeny: ($) => $.evolve({ clicks: (n) => n + 1 }),
    ClickedApproveWithSuggestions: ($) => $.evolve({ clicks: (n) => n + 1 }),
  },
  view: (h) =>
    h.div.children(
      ApprovalWrapper(h, {
        approvalStatus: h.props.approvalStatus,
        children: [h.div.class('text-sm').children('Run bun run typecheck')],
        onApprove: ApprovalMessage.ClickedApprove(),
        onStartDeny: ApprovalMessage.ClickedDeny(),
        onCancelDeny: ApprovalMessage.ClickedCancelDeny(),
        onSubmitDeny: ApprovalMessage.ClickedSubmitDeny(),
        isApproving: h.props.isApproving,
        isDenying: h.props.isDenying,
        hasDenyFeedback: h.props.hasDenyFeedback,
        isActionsHidden: h.props.isActionsHidden,
        suggestions: h.props.suggestions,
        onApproveWithSuggestions: h.props.withSuggestionHandler ? () => ApprovalMessage.ClickedApproveWithSuggestions() : undefined,
      }),
    ),
})
