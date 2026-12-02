import { Command, Subscription, type View, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	type ApplyPatchToolInput,
	type BashToolInput,
	type ConversationEvent,
	type EditToolInput,
	type ExitPlanModeToolInput,
	type GlobToolInput,
	type GrepToolInput,
	isAgentToolName,
	type LSToolInput,
	type MultiEditToolInput,
	type NotebookEditToolInput,
	type NotebookReadToolInput,
	normalizeSkillToolInput,
	parseMcpTextContent,
	parseMcpToolName,
	parseToolInput,
	type ReadToolInput,
	type TaskToolInput,
	type TodoWriteToolInput,
	type WebFetchToolInput,
	type WebSearchToolInput,
	type WriteToolInput,
} from '@humanlayer/ui/components/conversation-stream'
import { ApprovalWrapper } from '@humanlayer/ui/components/conversation-stream/approval-wrapper.ui'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { UnknownMessageContent } from '@humanlayer/ui/components/conversation-stream/message-content/unknown-message-content.ui'
import { ApplyPatchToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/apply-patch-tool-call-content.ui'
import { BashOutputToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/bash-output-tool-call-content.ui'
import { BashToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/bash-tool-call-content.ui'
import type { CommentGetToolInput } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-get-tool-call-content.ui'
import { CommentGetToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-get-tool-call-content.ui'
import type { CommentReplyToolInput } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-reply-tool-call-content.ui'
import { CommentReplyToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-reply-tool-call-content.ui'
import type { CommentResolveToolInput } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-resolve-tool-call-content.ui'
import { CommentResolveToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-resolve-tool-call-content.ui'
import { EditToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/edit-tool-call-content.ui'
import { ExitPlanModeToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/exit-plan-mode-tool-call-content.ui'
import { GlobToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/glob-tool-call-content.ui'
import { GrepToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/grep-tool-call-content.ui'
import { LSToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/ls-tool-call-content.ui'
import { MCPToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/mcp-tool-call-content.ui'
import { MultiEditToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/multi-edit-tool-call-content.ui'
import { NotebookEditToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/notebook-edit-tool-call-content.ui'
import { NotebookReadToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/notebook-read-tool-call-content.ui'
import { ReadToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/read-tool-call-content.ui'
import { RpiSkillToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/rpi-skill-tool-call-content.ui'
import { TaskToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/task-tool-call-content.ui'
import { TodoWriteToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/todo-write-tool-call-content.ui'
import { UnknownToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/unknown-tool-call-content.ui'
import { WebFetchToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/web-fetch-tool-call-content.ui'
import { WebSearchToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/web-search-tool-call-content.ui'
import { WriteToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/write-tool-call-content.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { getLabelColor } from '@humanlayer/ui/components/session-label-badge.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { RPI_SKILL_BY_NAME } from '@humanlayer/ui/constants/rpi-skills'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Copy, Eye, Share2, Split } from 'lucide'

import { useFocusStore } from '@/hooks/stores/focusStore'
import { isLocalCommandMessage } from '@/utils/sidebar-transforms'

import { AssistantMessageContent } from './AssistantMessageContent.ui'
import { NextStepButton } from './NextStepButton.ui'
import { UserMessageContent } from './UserMessageContent.ui'

// The React row took callbacks. Whether each one was given is a boolean prop (`canApprove` is `onApprove && onStartDeny`),
// and the callbacks themselves are the events the parent maps back to them.
export const ConversationEventRowProps = Schema.Struct({
	event: opaque<ConversationEvent>(),
	toolResult: Schema.optional(opaque<ConversationEvent>()),
	isFocused: Schema.optional(Schema.Boolean),
	isGroupItem: Schema.optional(Schema.Boolean),
	workingDir: Schema.optional(Schema.String),
	fileSnapshots: Schema.optional(opaque<Record<string, string>>()),
	// `use(SessionDetailContext)?.session.task_id`, read by the markdown inside: null outside a session.
	sessionTaskId: Schema.NullOr(Schema.String),
	// Read when a pointer enters or leaves the row, not while drawing.
	shouldIgnoreMouseEvent: opaque<() => boolean>(),
	canRequestModal: Schema.optional(Schema.Boolean),
	canOpenFile: Schema.optional(Schema.Boolean),
	// `onApprove && onStartDeny`.
	canApprove: Schema.optional(Schema.Boolean),
	canApproveWithSuggestions: Schema.optional(Schema.Boolean),
	canCancelDeny: Schema.optional(Schema.Boolean),
	canSubmitDeny: Schema.optional(Schema.Boolean),
	isApproving: Schema.optional(Schema.Boolean),
	isDenying: Schema.optional(Schema.Boolean),
	hasDenyFeedback: Schema.optional(Schema.Boolean),
	canCopy: Schema.optional(Schema.Boolean),
	canFork: Schema.optional(Schema.Boolean),
	canProceedToNextStep: Schema.optional(Schema.Boolean),
	isNextStepHidden: Schema.optional(Schema.Boolean),
	nextStepVariant: Schema.optional(Schema.Literals(['loud-success-cta', 'outline'])),
	nextStepLabelOverride: Schema.optional(Schema.String),
	nextStepDisabled: Schema.optional(Schema.Boolean),
	isApprovalActionsHidden: Schema.optional(Schema.Boolean),
	canViewArtifact: Schema.optional(Schema.Boolean),
	canShareArtifact: Schema.optional(Schema.Boolean),
	presentation: Schema.optional(Schema.Literals(['stream', 'pinned-user-message'])),
	canClickPinnedUserMessage: Schema.optional(Schema.Boolean),
})

type RowProps = Schema.Schema.Type<typeof ConversationEventRowProps>

const ConversationEventRowMessage = UiSchema.TaggedEnum({
	ChangedEditorFocus: { isEditorFocused: Schema.Boolean },
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
	PassedPointerGate: { entered: Schema.Boolean, ignored: Schema.Boolean },
	ClickedApprove: {},
	ClickedApproveWithSuggestions: { applied: opaque<PermissionUpdate[]>() },
	ClickedStartDeny: {},
	ClickedCancelDeny: {},
	ClickedSubmitDeny: {},
	ClickedOpenFile: { filePath: Schema.String },
	ClickedCopy: {},
	ClickedFork: {},
	ClickedProceed: {},
	ClickedViewArtifact: {},
	ClickedShareArtifact: {},
	RequestedOpenArtifact: { artifactId: Schema.String },
})

type Msg = Schema.Schema.Type<typeof ConversationEventRowMessage>

// The pointer events are `onFocusChange(event.id, 'mouse')` and `onFocusChange(null, 'mouse')`, already gated on
// `shouldIgnoreMouseEvent`.
export const ConversationEventRowEvents = UiSchema.TaggedEnum({
	ChangedFocus: { eventId: Schema.NullOr(Schema.String) },
	RequestedModal: {},
	RequestedOpenFile: { filePath: Schema.String },
	RequestedApprove: { approvalId: Schema.String },
	RequestedApproveWithSuggestions: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	RequestedStartDeny: { approvalId: Schema.String },
	RequestedCancelDeny: {},
	RequestedSubmitDeny: {},
	RequestedCopy: { content: Schema.String },
	RequestedFork: { eventId: Schema.String },
	RequestedNextStep: { eventId: Schema.String, suggestion: opaque<NextStepSuggestion>() },
	RequestedViewArtifact: {},
	RequestedShareArtifact: {},
	ClickedPinnedUserMessage: {},
	RequestedOpenArtifact: { artifactId: Schema.String },
})

const GatePointer = Command.make(
	'app/conversation-stream/GateRowPointer',
	{ args: { entered: Schema.Boolean, shouldIgnoreMouseEvent: opaque<() => boolean>() } },
	({ entered, shouldIgnoreMouseEvent }) =>
		Effect.sync(() =>
			ConversationEventRowMessage.PassedPointerGate({ entered, ignored: shouldIgnoreMouseEvent() }),
		),
)

interface SharedToolProps {
	readonly approvalStatus: ConversationEvent['approvalStatus']
	readonly isCompleted: boolean | undefined
	readonly toolResultContent: string | undefined
	readonly isFocused: boolean
	readonly isGroupItem: boolean
}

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

// Normalize tool name for case-insensitive, underscore-insensitive matching
// Claude Code uses PascalCase (Bash), CodeLayer uses lowercase/snake_case (bash, web_search)
const normalizedToolNameOf = (event: ConversationEvent) => event.toolName?.toLowerCase().replace(/_/g, '')

const rpiSkillOf = (event: ConversationEvent) => {
	if (event.eventType !== 'tool_call' || normalizedToolNameOf(event) !== 'skill') {
		return undefined
	}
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
	const commentCommon = {
		approvalStatus,
		isCompleted,
		toolResultContent: parseMcpTextContent(shared.toolResultContent),
		isFocused,
		isGroupItem,
	}
	if (method === 'update_artifact_comments') {
		const resolveInput = parseToolInput<CommentResolveToolInput>(event.toolInputJson)
		if (resolveInput) {
			return CommentResolveToolCallContent(h, { toolInput: resolveInput, ...commentCommon })
		}
	} else if (method === 'reply_to_artifact_comment') {
		const replyInput = parseToolInput<CommentReplyToolInput>(event.toolInputJson)
		if (replyInput) {
			return CommentReplyToolCallContent(h, { toolInput: replyInput, ...commentCommon })
		}
	} else if (method === 'get_artifact_comments') {
		const getInput = parseToolInput<CommentGetToolInput>(event.toolInputJson)
		if (getInput) {
			return CommentGetToolCallContent(h, { toolInput: getInput, ...commentCommon })
		}
	}

	// Fall through to generic MCP renderer if no specific renderer matched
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

const unknownToolContent = (h: Html.H<Msg>, event: ConversationEvent, shared: SharedToolProps) => {
	const unknownInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
	return UnknownToolCallContent(h, {
		toolName: event.toolName,
		toolInput: unknownInput || undefined,
		isCompleted: shared.isCompleted,
		toolResultContent: shared.toolResultContent,
		isFocused: shared.isFocused,
		isGroupItem: shared.isGroupItem,
	})
}

const toolCallContent = (h: Html.H<Msg>, props: RowProps, skill: ReturnType<typeof rpiSkillOf>) => {
	const { event, toolResult, workingDir, fileSnapshots, canOpenFile = false } = props
	const { isFocused = false, isGroupItem = false } = props
	const toolResultContent = toolResult?.toolResultContent
	const shared: SharedToolProps = {
		approvalStatus: event.approvalStatus,
		isCompleted: event.isCompleted,
		toolResultContent,
		isFocused,
		isGroupItem,
	}
	const onOpenFile = canOpenFile
		? (filePath: string): Msg => ConversationEventRowMessage.ClickedOpenFile({ filePath })
		: undefined

	switch (normalizedToolNameOf(event)) {
		case 'bash': {
			const bashInput = parseToolInput<BashToolInput>(event.toolInputJson)
			return bashInput
				? BashToolCallContent(h, { key: 'tool-content', props: { toolInput: bashInput, ...shared } })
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
			return readInput
				? ReadToolCallContent(h, { toolInput: readInput, ...shared, workingDir, onOpenFile })
				: null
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
			return editInput
				? EditToolCallContent(h, { toolInput: editInput, ...shared, workingDir, onOpenFile })
				: null
		}
		case 'multiedit': {
			const multiEditInput = parseToolInput<MultiEditToolInput>(event.toolInputJson)
			return multiEditInput
				? MultiEditToolCallContent(h, { toolInput: multiEditInput, ...shared, workingDir, onOpenFile })
				: null
		}
		case 'applypatch': {
			const applyPatchInput = parseToolInput<ApplyPatchToolInput>(event.toolInputJson)
			return applyPatchInput
				? ApplyPatchToolCallContent(h, { toolInput: applyPatchInput, ...shared, workingDir, onOpenFile })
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
			return notebookReadInput
				? NotebookReadToolCallContent(h, { toolInput: notebookReadInput, ...shared })
				: null
		}
		case 'notebookedit': {
			const notebookEditInput = parseToolInput<NotebookEditToolInput>(event.toolInputJson)
			return notebookEditInput
				? NotebookEditToolCallContent(h, { toolInput: notebookEditInput, ...shared })
				: null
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
			return unknownToolContent(h, event, shared)
		}
		default: {
			// Handle MCP tools and unknown tools
			if (event.toolName?.startsWith('mcp__')) {
				return mcpContent(h, event, shared, event.toolName)
			}
			return unknownToolContent(h, event, shared)
		}
	}
}

const assistantContent = (h: Html.H<Msg>, props: RowProps, isThinking: boolean) => {
	const { event, isFocused = false } = props
	// Wrap assistant message content with optional NextStepButton
	const body = AssistantMessageContent(h, {
		key: 'message-content',
		content: event.content || '',
		isThinking,
		sessionTaskId: props.sessionTaskId,
		onOpenArtifact: (artifactId) => ConversationEventRowMessage.RequestedOpenArtifact({ artifactId }),
	})
	const suggestion = event.nextStepSuggestion
	if (suggestion?.extraction.type === 'next_step_found' && props.canProceedToNextStep && !props.isNextStepHidden) {
		return h.div.class('flex-1').children(
			body,
			NextStepButton(h, {
				suggestion,
				eventId: event.id,
				onProceed: ConversationEventRowMessage.ClickedProceed(),
				isFocused,
				variant: props.nextStepVariant,
				labelOverride: props.nextStepLabelOverride,
				disabled: props.nextStepDisabled,
			}),
		)
	}
	return body
}

const messageContent = (h: Html.H<Msg>, props: RowProps, isThinking: boolean, isPinnedUserMessage: boolean) => {
	const { event } = props
	if (event.role === 'user') {
		return UserMessageContent(h, {
			key: 'message-content',
			content: event.content || '',
			sender: event.sender,
			truncate: isPinnedUserMessage,
			sessionTaskId: props.sessionTaskId,
			onOpenArtifact: (artifactId) => ConversationEventRowMessage.RequestedOpenArtifact({ artifactId }),
		})
	}
	if (event.role === 'assistant') {
		return assistantContent(h, props, isThinking)
	}
	return UnknownMessageContent(h)
}

const withArtifactActions = <Content extends View.Children<Msg>>(h: Html.H<Msg>, props: RowProps, content: Content) => {
	if (!props.canViewArtifact) {
		return content
	}
	return [
		h.div.class('flex-1').children(
			content,
			h.div
				.class('mt-3 flex gap-2')
				.attr('data-artifact-actions', props.event.id)
				.children(
					Button(h, { variant: 'outline', class: 'h-auto px-2 py-0.5 text-xs' })
						.on('click', () => ConversationEventRowMessage.ClickedViewArtifact())
						.children(Icon(h, 'Eye', Eye, { class: 'mr-1 h-3 w-3' }), 'View artifact'),
					props.canShareArtifact
						? Button(h, { variant: 'outline', class: 'h-auto px-2 py-0.5 text-xs' })
								.on('click', () => ConversationEventRowMessage.ClickedShareArtifact())
								.children(Icon(h, 'Share2', Share2, { class: 'mr-1 h-3 w-3' }), 'Share artifact')
						: null,
				),
		),
	]
}

const hoverIconButton = (h: Html.H<Msg>, message: Msg) =>
	Button(h, {
		variant: 'ghost',
		size: 'icon',
		class: 'w-6 h-6 opacity-0 group-hover:opacity-100 transition-opacity duration-200',
	}).on('click', () => message)

/**
 * One event of the conversation: its icon, its content by event type, the approval buttons, the copy and fork
 * buttons and the timestamp. Draw it as `ConversationEventRow(h, { key: event.id, props, onEmit })`. It reads the focus
 * store itself (the accent bar drops while the composer's editor has focus). `ConversationEventRowEvents` are the React
 * callbacks; the callbacks that only returned a promise or a boolean are `can*` props. A row in a list needs its own `key`.
 */
export const ConversationEventRow = Html.component({
	name: 'ConversationEventRow',
	props: ConversationEventRowProps,
	model: Schema.Struct({ isEditorFocused: Schema.Boolean }),
	message: ConversationEventRowMessage,
	events: ConversationEventRowEvents,
}).make({
	init: () => ({ isEditorFocused: useFocusStore.getState().isEditorFocused }),
	update: {
		ChangedEditorFocus: ($, { isEditorFocused }) => $.evolve({ isEditorFocused }),
		ClickedRow: ($) => {
			if ($.props.presentation === 'pinned-user-message') {
				return $.props.canClickPinnedUserMessage
					? $.emit(ConversationEventRowEvents.ClickedPinnedUserMessage())
					: $.model
			}
			return $.props.event.eventType === 'tool_call' && $.props.canRequestModal
				? $.emit(ConversationEventRowEvents.RequestedModal())
				: $.model
		},
		EnteredRow: ($) =>
			$.run(GatePointer.make({ entered: true, shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent })),
		LeftRow: ($) =>
			$.run(GatePointer.make({ entered: false, shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent })),
		PassedPointerGate: ($, { entered, ignored }) =>
			ignored
				? $.model
				: $.emit(ConversationEventRowEvents.ChangedFocus({ eventId: entered ? $.props.event.id : null })),
		ClickedApprove: ($) => {
			const approvalId = $.props.event.approvalId
			return approvalId === undefined
				? $.model
				: $.emit(ConversationEventRowEvents.RequestedApprove({ approvalId }))
		},
		ClickedApproveWithSuggestions: ($, { applied }) => {
			const approvalId = $.props.event.approvalId
			return approvalId === undefined
				? $.model
				: $.emit(ConversationEventRowEvents.RequestedApproveWithSuggestions({ approvalId, applied }))
		},
		ClickedStartDeny: ($) => {
			const approvalId = $.props.event.approvalId
			return approvalId === undefined
				? $.model
				: $.emit(ConversationEventRowEvents.RequestedStartDeny({ approvalId }))
		},
		ClickedCancelDeny: ($) => $.emit(ConversationEventRowEvents.RequestedCancelDeny()),
		ClickedSubmitDeny: ($) => $.emit(ConversationEventRowEvents.RequestedSubmitDeny()),
		ClickedOpenFile: ($, { filePath }) => $.emit(ConversationEventRowEvents.RequestedOpenFile({ filePath })),
		ClickedCopy: ($) => $.emit(ConversationEventRowEvents.RequestedCopy({ content: $.props.event.content ?? '' })),
		ClickedFork: ($) => $.emit(ConversationEventRowEvents.RequestedFork({ eventId: $.props.event.id })),
		ClickedProceed: ($) => {
			const suggestion = $.props.event.nextStepSuggestion
			return suggestion
				? $.emit(ConversationEventRowEvents.RequestedNextStep({ eventId: $.props.event.id, suggestion }))
				: $.model
		},
		ClickedViewArtifact: ($) => $.emit(ConversationEventRowEvents.RequestedViewArtifact()),
		ClickedShareArtifact: ($) => $.emit(ConversationEventRowEvents.RequestedShareArtifact()),
		RequestedOpenArtifact: ($, { artifactId }) =>
			$.emit(ConversationEventRowEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: () => [
		Subscription.make(
			'editor-focus',
			zustandStream(useFocusStore, (state) => state.isEditorFocused).pipe(
				Stream.map((isEditorFocused) => ConversationEventRowMessage.ChangedEditorFocus({ isEditorFocused })),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		const { event, isFocused = false, isGroupItem = false } = props
		const isPinnedUserMessage = props.presentation === 'pinned-user-message'
		const isThinking = Boolean(
			event.eventType === 'thinking' || (event.role === 'assistant' && event.content?.startsWith('<thinking>')),
		)

		// Determine if this is a subagent task
		const isNamedSubagent = isNamedSubagentOf(event)

		const skill = rpiSkillOf(event)
		const skillColor = skill?.color ?? null

		// Render content based on event type
		const baseContent =
			event.eventType === 'tool_call'
				? toolCallContent(h, props, skill)
				: messageContent(h, props, isThinking, isPinnedUserMessage)
		const content = withArtifactActions(h, props, [baseContent])

		// Wrap in approval UI if pending
		const needsApproval = event.approvalStatus === 'pending' && event.approvalId && props.canApprove
		const body = needsApproval
			? ApprovalWrapper(h, {
					approvalStatus: event.approvalStatus,
					children: content,
					onApprove: ConversationEventRowMessage.ClickedApprove(),
					onStartDeny: ConversationEventRowMessage.ClickedStartDeny(),
					onCancelDeny: props.canCancelDeny ? ConversationEventRowMessage.ClickedCancelDeny() : undefined,
					onSubmitDeny: props.canSubmitDeny ? ConversationEventRowMessage.ClickedSubmitDeny() : undefined,
					isApproving: props.isApproving ?? false,
					isDenying: props.isDenying ?? false,
					hasDenyFeedback: props.hasDenyFeedback ?? false,
					isActionsHidden: props.isApprovalActionsHidden ?? false,
					suggestions: event.suggestions,
					onApproveWithSuggestions: props.canApproveWithSuggestions
						? (applied) => ConversationEventRowMessage.ClickedApproveWithSuggestions({ applied })
						: undefined,
				})
			: content

		// Role tint instead of row separators: user messages get a faint contrasting
		// background; every other row (assistant, tools, thinking, …) stays plain.
		const isUserMessage = event.eventType === 'message' && event.role === 'user'
		const rowClasses = cn(
			'group p-4 transition-colors duration-200 border-l-2 relative',
			event.eventType === 'tool_call' && props.canRequestModal && 'cursor-pointer',
			isPinnedUserMessage && 'cursor-pointer',
			isUserMessage && 'bg-accent/10',
			isFocused
				? cn(
						'bg-accent/5',
						model.isEditorFocused ? 'border-l-transparent' : 'border-l-[var(--terminal-accent)]',
					)
				: skillColor
					? ''
					: 'border-l-transparent',
			isGroupItem && 'p-2 pl-4',
		)

		const containerClasses = cn(
			isGroupItem &&
				'relative pl-6 before:absolute before:left-6 before:top-0 before:bottom-0 before:border-l-2 before:border-muted/20',
		)

		const isClickable = isPinnedUserMessage || (event.eventType === 'tool_call' && !!props.canRequestModal)

		const plainRow = h.div
			.class(rowClasses)
			.attr('data-event-id', event.id)
			.on('mouseenter', ConversationEventRowMessage.EnteredRow())
			.on('mouseleave', ConversationEventRowMessage.LeftRow())
		const styledRow =
			!isFocused && skillColor
				? plainRow.style({
						borderLeftColor: skillColor,
						backgroundColor: `color-mix(in srgb, ${skillColor} 15%, transparent)`,
					})
				: plainRow
		const interactiveRow = isClickable
			? styledRow
					.attr('role', 'button')
					.attr('tabindex', '0')
					.on('click', ConversationEventRowMessage.ClickedRow())
					.on(
						'keydown',
						(keyEvent) =>
							keyEvent.key === 'Enter' || keyEvent.key === ' '
								? ConversationEventRowMessage.ClickedRow()
								: undefined,
						{ preventDefault: true },
					)
			: styledRow

		const showCopy =
			event.eventType === 'message' &&
			(event.role === 'user' || event.role === 'assistant') &&
			event.content &&
			props.canCopy
		// Show fork button only for user messages (exclude local-command-stdout)
		const showFork =
			event.eventType === 'message' &&
			event.role === 'user' &&
			props.canFork &&
			!isLocalCommandMessage(event.content)

		const row = interactiveRow.children(
			h.div.class('flex items-start gap-4').children(
				// Left side: Icon and content
				h.div.class('flex-1 min-w-0').children(
					h.div.class('flex items-baseline gap-2').children(
						!(event.role === 'user' && event.eventType === 'message' && event.sender)
							? h.span
									.class(
										cn(
											'text-sm align-middle relative top-[1px]',
											isThinking ? 'text-muted-foreground' : 'text-accent',
										),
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
									)
							: null,
						h.div.class('flex-1 min-w-0').children(body),
					),
				),
				// Right side: Copy button (for messages) and Timestamp
				h.div.class('flex items-center gap-2 flex-shrink-0').children(
					// Show copy button only for user/assistant messages with content
					showCopy
						? Tooltip(h, {
								key: 'copy-tooltip',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										hoverIconButton(h, ConversationEventRowMessage.ClickedCopy()),
									).children(
										Icon(h, 'Copy', Copy, { class: 'w-3 h-3' }),
										TooltipContent(h, tooltip, {
											class: 'flex items-center gap-1.5',
											children: [
												h.span.children('Copy message'),
												KeyboardShortcut(h, { size: 'xs' }).children('y'),
											],
										}),
									),
							})
						: null,
					showFork
						? Tooltip(h, {
								key: 'fork-tooltip',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										hoverIconButton(h, ConversationEventRowMessage.ClickedFork()),
									).children(
										Icon(h, 'Split', Split, { class: 'w-3 h-3' }),
										TooltipContent(h, tooltip, {
											class: 'flex items-center gap-1.5',
											children: [
												h.span.children('Fork from here'),
												KeyboardShortcut(h, { size: 'xs' }).children('⌘+Y'),
											],
										}),
									),
							})
						: null,
					event.createdAt
						? Tooltip(h, {
								key: 'time-tooltip',
								props: {},
								view: (tooltip) =>
									TooltipSpanTrigger(
										tooltip,
										h.span.class('cursor-help text-xs text-muted-foreground/60'),
									).children(
										formatCompactRelativeTime(event.createdAt),
										TooltipContent(h, tooltip, {
											children: [formatLocalAbsoluteTime(event.createdAt)],
										}),
									),
							})
						: null,
				),
			),
		)

		if (isGroupItem) {
			return h.div.class(containerClasses).children(row)
		}

		return row
	},
})
