import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { AgentPreview } from '@humanlayer/ui/components/conversation-stream/agent-preview.ui'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { StatusBadge } from '@humanlayer/ui/components/conversation-stream/status-badge.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

import { AssistantMessageContent } from './AssistantMessageContent.ui'
import { ConversationEventRow } from './ConversationEventRow.ui'

// The React row took the row callbacks. Whether each one was given is a boolean prop (`canApprove` is `onApprove && onStartDeny`),
// and the callbacks themselves are the events the parent maps back to them. `onFocusChange(eventId, 'mouse')` is `ChangedFocus`.
// `sessionTaskId` is `use(SessionDetailContext)?.session.task_id`, read by the markdown inside.
export const AgentGroupEventRowProps = Schema.Struct({
	group: opaque<AgentEventGroup>(),
	isExpanded: Schema.Boolean,
	toolResultsByKey: opaque<Record<string, ConversationEvent>>(),
	isFocused: Schema.optional(Schema.Boolean),
	focusedEventId: Schema.optional(Schema.NullOr(Schema.String)),
	approvingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
	denyingApprovalId: Schema.optional(Schema.NullOr(Schema.String)),
	isInterrupted: Schema.Boolean,
	isSessionActive: Schema.Boolean,
	isCurrentTurn: Schema.Boolean,
	renderChildren: Schema.Boolean,
	sessionTaskId: Schema.NullOr(Schema.String),
	// Read when a pointer enters or leaves a sub-row, not while drawing.
	shouldIgnoreMouseEvent: opaque<() => boolean>(),
	workingDir: Schema.optional(Schema.String),
	fileSnapshots: Schema.optional(opaque<Record<string, string>>()),
	canRequestModal: Schema.optional(Schema.Boolean),
	canOpenFile: Schema.optional(Schema.Boolean),
	canApprove: Schema.optional(Schema.Boolean),
	canApproveWithSuggestions: Schema.optional(Schema.Boolean),
	canCancelDeny: Schema.optional(Schema.Boolean),
	canSubmitDeny: Schema.optional(Schema.Boolean),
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

export const AgentGroupEventRowEvents = UiSchema.TaggedEnum({
	RequestedToggle: {},
	ChangedFocus: { eventId: Schema.NullOr(Schema.String) },
	RequestedModal: { toolCall: opaque<ConversationEvent>(), toolResult: Schema.optional(opaque<ConversationEvent>()) },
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

const AgentGroupEventRowMessage = UiSchema.TaggedEnum({
	ClickedHeader: {},
	ChangedRowFocus: { eventId: Schema.NullOr(Schema.String) },
	RequestedModalRow: {
		toolCall: opaque<ConversationEvent>(),
		toolResult: Schema.optional(opaque<ConversationEvent>()),
	},
	RequestedOpenFileRow: { filePath: Schema.String },
	RequestedApproveRow: { approvalId: Schema.String },
	RequestedApproveWithSuggestionsRow: { approvalId: Schema.String, applied: opaque<PermissionUpdate[]>() },
	RequestedStartDenyRow: { approvalId: Schema.String },
	RequestedCancelDenyRow: {},
	RequestedSubmitDenyRow: {},
	RequestedCopyRow: { content: Schema.String },
	RequestedForkRow: { eventId: Schema.String },
	RequestedNextStepRow: { eventId: Schema.String, suggestion: opaque<NextStepSuggestion>() },
	RequestedViewArtifactRow: {},
	RequestedShareArtifactRow: {},
	ClickedPinnedUserMessageRow: {},
	RequestedOpenArtifactRow: { artifactId: Schema.String },
})

/** Parse the agent tool input JSON, falling back to safe defaults on error. */
const parseAgentInput = (
	toolInputJson: string | undefined | null,
): { displayName: string; description: string; isNamedSubagent: boolean } => {
	try {
		const agentInput = JSON.parse(toolInputJson || '{}')
		return {
			displayName: agentInput.subagent_type || 'Agent',
			description: agentInput.description || '',
			isNamedSubagent: !!agentInput.subagent_type,
		}
	} catch {
		return { displayName: 'Agent', description: '', isNamedSubagent: false }
	}
}

// The port of `AgentGroupEventRow`, drawn as `AgentGroupEventRow(h, { key: group.parentAgent.id, props, onEmit })`. `onToggle` is
// `RequestedToggle`; every row callback is the event of the same name (`RequestedModal` carries the sub-event it came from).
// The header click cannot stop the click reaching an ancestor (the kit has no `stopPropagation`).
export const AgentGroupEventRow = Html.component({
	name: 'AgentGroupEventRow',
	props: AgentGroupEventRowProps,
	model: Schema.Struct({}),
	message: AgentGroupEventRowMessage,
	events: AgentGroupEventRowEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedHeader: ($) => $.emit(AgentGroupEventRowEvents.RequestedToggle()),
		ChangedRowFocus: ($, { eventId }) => $.emit(AgentGroupEventRowEvents.ChangedFocus({ eventId })),
		RequestedModalRow: ($, { toolCall, toolResult }) =>
			$.emit(AgentGroupEventRowEvents.RequestedModal({ toolCall, toolResult })),
		RequestedOpenFileRow: ($, { filePath }) => $.emit(AgentGroupEventRowEvents.RequestedOpenFile({ filePath })),
		RequestedApproveRow: ($, { approvalId }) => $.emit(AgentGroupEventRowEvents.RequestedApprove({ approvalId })),
		RequestedApproveWithSuggestionsRow: ($, { approvalId, applied }) =>
			$.emit(AgentGroupEventRowEvents.RequestedApproveWithSuggestions({ approvalId, applied })),
		RequestedStartDenyRow: ($, { approvalId }) =>
			$.emit(AgentGroupEventRowEvents.RequestedStartDeny({ approvalId })),
		RequestedCancelDenyRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedCancelDeny()),
		RequestedSubmitDenyRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedSubmitDeny()),
		RequestedCopyRow: ($, { content }) => $.emit(AgentGroupEventRowEvents.RequestedCopy({ content })),
		RequestedForkRow: ($, { eventId }) => $.emit(AgentGroupEventRowEvents.RequestedFork({ eventId })),
		RequestedNextStepRow: ($, { eventId, suggestion }) =>
			$.emit(AgentGroupEventRowEvents.RequestedNextStep({ eventId, suggestion })),
		RequestedViewArtifactRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedViewArtifact()),
		RequestedShareArtifactRow: ($) => $.emit(AgentGroupEventRowEvents.RequestedShareArtifact()),
		ClickedPinnedUserMessageRow: ($) => $.emit(AgentGroupEventRowEvents.ClickedPinnedUserMessage()),
		RequestedOpenArtifactRow: ($, { artifactId }) =>
			$.emit(AgentGroupEventRowEvents.RequestedOpenArtifact({ artifactId })),
	},
	view: (h) => {
		const props = h.props
		const { group, isExpanded, isFocused, focusedEventId, approvingApprovalId, denyingApprovalId } = props
		const { parentAgent, subAgentEvents, toolCallCount, latestEvent, hasPendingApproval, finalResponse } = group
		const isRunning = !parentAgent.isCompleted && props.isSessionActive && props.isCurrentTurn
		const showInterrupted = !parentAgent.isCompleted && props.isInterrupted && props.isCurrentTurn
		const isEventCompleted = parentAgent.isCompleted || showInterrupted || (!isRunning && !hasPendingApproval)
		const { displayName, description, isNamedSubagent } = parseAgentInput(parentAgent.toolInputJson)

		// Priority-ordered status badge: interrupted > pending > running.
		const statusBadge = () => {
			if (showInterrupted) {
				return StatusBadge(h, { status: 'interrupted' })
			}
			if (hasPendingApproval) {
				return StatusBadge(h, { status: 'pending' })
			}
			if (isRunning) {
				return StatusBadge(h, { status: 'groupRunning' })
			}
			return null
		}

		// Collapsed tool-call preview: shows the most recent tool call name/args.
		const collapsedPreview = () => {
			if (toolCallCount === 0) {
				return null
			}
			const toolCalls = subAgentEvents.filter((e) => e.eventType === 'tool_call')
			const latestToolCall = toolCalls[toolCalls.length - 1]
			// Use most recent tool call; fall back to latestEvent when no tool calls yet.
			const eventToShow = latestToolCall || latestEvent
			if (!eventToShow) {
				return null
			}
			return AgentPreview(h, { latestEvent: eventToShow, toolCallCount })
		}

		const titleRow = h.div.class('flex items-center gap-2').children(
			h.span.class('text-sm font-medium text-[var(--terminal-accent)]').children(displayName),
			description ? h.span.class('text-sm text-muted-foreground truncate').children(description) : null,
			// Status badges: interrupted > pending > running
			statusBadge(),
		)

		const summary = h.div
			.class('flex-1 min-w-0')
			// Collapsed preview: show all tool calls with their arguments
			.children(titleRow, isExpanded ? null : collapsedPreview())

		// Relative-time tooltip for the event's createdAt timestamp.
		const timestamp = parentAgent.createdAt
			? Tooltip(h, {
					key: 'timestamp-tooltip',
					props: {},
					view: (tooltip) =>
						TooltipDivTrigger(
							tooltip,
							h.div.class('cursor-help text-xs text-muted-foreground/60'),
						).children(
							formatCompactRelativeTime(parentAgent.createdAt),
							TooltipContent(h, tooltip, {
								children: [formatLocalAbsoluteTime(parentAgent.createdAt)],
							}),
						),
				})
			: null

		const header = h.div
			.class(
				isFocused
					? 'flex items-start gap-2 p-4 cursor-pointer transition-colors duration-200 border-l-2 border-l-[var(--terminal-accent)] bg-accent/5'
					: 'flex items-start gap-2 p-4 cursor-pointer transition-colors duration-200 border-l-2 border-l-transparent hover:bg-muted/10',
			)
			.on('click', AgentGroupEventRowMessage.ClickedHeader())
			.attrs({
				role: 'button',
				'aria-expanded': String(isExpanded),
				'data-event-id': parentAgent.id,
			})
			.children(
				Icon(h, 'ChevronDown', ChevronDown, {
					class: isExpanded
						? 'w-4 h-4 mt-0.5 transition-transform'
						: 'w-4 h-4 mt-0.5 transition-transform -rotate-90',
				}),
				EventIcon(h, {
					type: parentAgent.eventType,
					toolName: parentAgent.toolName,
					isCompleted: isEventCompleted,
					isNamedSubagent,
					size: 'md',
				}),
				summary,
				timestamp,
			)

		const expandedChildren = () =>
			h.div.class('ml-6 border-l-2 border-muted/20').children(
				subAgentEvents
					.filter((e) => e.eventType !== 'tool_result')
					.map((subEvent) =>
						ConversationEventRow(h, {
							key: subEvent.id,
							props: {
								event: subEvent,
								toolResult: subEvent.toolId ? props.toolResultsByKey[subEvent.toolId] : undefined,
								isGroupItem: true,
								isFocused: focusedEventId === subEvent.id,
								workingDir: props.workingDir,
								fileSnapshots: props.fileSnapshots,
								sessionTaskId: props.sessionTaskId,
								shouldIgnoreMouseEvent: props.shouldIgnoreMouseEvent,
								canRequestModal: props.canRequestModal,
								canOpenFile: props.canOpenFile,
								canApprove: props.canApprove,
								canApproveWithSuggestions: props.canApproveWithSuggestions,
								canCancelDeny: props.canCancelDeny,
								canSubmitDeny: props.canSubmitDeny,
								isApproving: approvingApprovalId === subEvent.approvalId,
								isDenying: denyingApprovalId === subEvent.approvalId,
								hasDenyFeedback: props.hasDenyFeedback,
								canCopy: props.canCopy,
								canFork: props.canFork,
								canProceedToNextStep: props.canProceedToNextStep,
								isNextStepHidden: props.isNextStepHidden,
								nextStepVariant: props.nextStepVariant,
								nextStepLabelOverride: props.nextStepLabelOverride,
								nextStepDisabled: props.nextStepDisabled,
								isApprovalActionsHidden: props.isApprovalActionsHidden,
								canViewArtifact: props.canViewArtifact,
								canShareArtifact: props.canShareArtifact,
								presentation: props.presentation,
								canClickPinnedUserMessage: props.canClickPinnedUserMessage,
							},
							onEmit: {
								ChangedFocus: ({ eventId }) => AgentGroupEventRowMessage.ChangedRowFocus({ eventId }),
								RequestedModal: () =>
									AgentGroupEventRowMessage.RequestedModalRow({
										toolCall: subEvent,
										toolResult: subEvent.toolId
											? props.toolResultsByKey[subEvent.toolId]
											: undefined,
									}),
								RequestedOpenFile: ({ filePath }) =>
									AgentGroupEventRowMessage.RequestedOpenFileRow({ filePath }),
								RequestedApprove: ({ approvalId }) =>
									AgentGroupEventRowMessage.RequestedApproveRow({ approvalId }),
								RequestedApproveWithSuggestions: ({ approvalId, applied }) =>
									AgentGroupEventRowMessage.RequestedApproveWithSuggestionsRow({
										approvalId,
										applied,
									}),
								RequestedStartDeny: ({ approvalId }) =>
									AgentGroupEventRowMessage.RequestedStartDenyRow({ approvalId }),
								RequestedCancelDeny: () => AgentGroupEventRowMessage.RequestedCancelDenyRow(),
								RequestedSubmitDeny: () => AgentGroupEventRowMessage.RequestedSubmitDenyRow(),
								RequestedCopy: ({ content }) => AgentGroupEventRowMessage.RequestedCopyRow({ content }),
								RequestedFork: ({ eventId }) => AgentGroupEventRowMessage.RequestedForkRow({ eventId }),
								RequestedNextStep: ({ eventId, suggestion }) =>
									AgentGroupEventRowMessage.RequestedNextStepRow({ eventId, suggestion }),
								RequestedViewArtifact: () => AgentGroupEventRowMessage.RequestedViewArtifactRow(),
								RequestedShareArtifact: () => AgentGroupEventRowMessage.RequestedShareArtifactRow(),
								ClickedPinnedUserMessage: () => AgentGroupEventRowMessage.ClickedPinnedUserMessageRow(),
								RequestedOpenArtifact: ({ artifactId }) =>
									AgentGroupEventRowMessage.RequestedOpenArtifactRow({ artifactId }),
							},
						}),
					),
				// Final assistant response
				finalResponse
					? h.div.class('flex items-start gap-2 p-4 border-t border-muted/10').children(
							EventIcon(h, { type: 'message', role: 'assistant', size: 'md' }),
							h.div.class('flex-1 min-w-0').children(
								AssistantMessageContent(h, {
									content: finalResponse,
									sessionTaskId: props.sessionTaskId,
									onOpenArtifact: (artifactId) =>
										AgentGroupEventRowMessage.RequestedOpenArtifactRow({ artifactId }),
								}),
							),
						)
					: null,
			)

		return h.div.children(
			// Collapsible header
			header,
			// Expanded children
			isExpanded && props.renderChildren ? expandedChildren() : null,
		)
	},
})
