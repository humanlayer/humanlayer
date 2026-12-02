import type { Html } from '@effect/ui/html'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import { parseSuggestions } from '@humanlayer/db/zodschemas/permission-update'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	type ApplyPatchToolInput,
	type BashToolInput,
	type CommentGetToolInput,
	type CommentReplyToolInput,
	type CommentResolveToolInput,
	type ConversationEvent,
	type EditToolInput,
	type ExitPlanModeToolInput,
	type GlobToolInput,
	type GrepToolInput,
	type LSToolInput,
	type MultiEditToolInput,
	type NotebookEditToolInput,
	type NotebookReadToolInput,
	parseMcpTextContent,
	parseMcpToolName,
	parseToolInput,
	type ReadToolInput,
	type SkillToolInput,
	type TaskToolInput,
	type TodoWriteToolInput,
	type WebFetchToolInput,
	type WebSearchToolInput,
	type WriteToolInput,
} from '@humanlayer/ui/components/conversation-stream'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { AssistantMessageContent } from '@humanlayer/ui/components/conversation-stream/message-content/assistant-message-content.ui'
import { UnknownMessageContent } from '@humanlayer/ui/components/conversation-stream/message-content/unknown-message-content.ui'
import { UserMessageContent } from '@humanlayer/ui/components/conversation-stream/message-content/user-message-content.ui'
import { ApplyPatchToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/apply-patch-tool-call-content.ui'
import { BashOutputToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/bash-output-tool-call-content.ui'
import { BashToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/bash-tool-call-content.ui'
import { CommentGetToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-get-tool-call-content.ui'
import { CommentReplyToolCallContent } from '@humanlayer/ui/components/conversation-stream/tool-content/comment-reply-tool-call-content.ui'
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
import { getLabelColor } from '@humanlayer/ui/components/session-label-badge.ui'
import { RPI_SKILL_BY_NAME } from '@humanlayer/ui/constants/rpi-skills'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { ChevronDown, LoaderCircle, MessageCircleX, TriangleAlert } from 'lucide'

import { getMobileToolDisplayLabel, isThinkingEvent } from '@/utils/mobile-conversation-events'

export function deriveCollapsedPreview(event: ConversationEvent): string {
	if (event.eventType === 'tool_call') {
		const normalized = event.toolName?.toLowerCase().replace(/_/g, '')
		const input = parseToolInput<Record<string, unknown>>(event.toolInputJson)
		switch (normalized) {
			case 'bash': {
				const command = (input?.command as string | undefined) ?? ''
				return command.split('\n')[0] || 'bash'
			}
			case 'bashoutput':
				return 'bash output'
			case 'read':
			case 'write':
			case 'edit':
			case 'multiedit':
				return (input?.file_path as string | undefined) ?? event.toolName ?? ''
			case 'applypatch': {
				// ApplyPatch input is a raw patch body; surface the first touched file.
				const patchText = (input?.patch_text as string | undefined) ?? ''
				const fileLine = patchText.split('\n').find((line) => /^\*\*\* (Add|Update|Delete) File: /.test(line))
				return fileLine?.replace(/^\*\*\* (Add|Update|Delete) File: /, '') ?? 'apply patch'
			}
			case 'grep':
				return (input?.pattern as string | undefined) ?? 'grep'
			case 'glob':
				return (input?.pattern as string | undefined) ?? 'glob'
			case 'ls':
			case 'list':
				return (input?.path as string | undefined) ?? 'ls'
			case 'websearch':
				return (input?.query as string | undefined) ?? 'search'
			case 'webfetch':
				return (input?.url as string | undefined) ?? 'fetch'
			case 'todowrite': {
				const todos = input?.todos as unknown[] | undefined
				return `TODO (${todos?.length ?? 0})`
			}
			case 'exitplanmode':
				return 'Exit plan mode'
			case 'skill':
				return `/${(input?.skill as string | undefined) ?? 'skill'}`
			case 'notebookread':
			case 'notebookedit':
				return (input?.notebook_path as string | undefined) ?? 'notebook'
			case 'task':
			case 'agent':
				return (input?.description as string | undefined) ?? event.toolName ?? 'task'
			default:
				if (event.toolName?.startsWith('mcp__')) {
					const { method } = parseMcpToolName(event.toolName)
					return method || event.toolName
				}
				return event.toolName ?? 'tool'
		}
	}

	const content = event.content ?? ''
	if (content.startsWith('<thinking>')) {
		const end = content.indexOf('</thinking>')
		const body = end === -1 ? content.slice('<thinking>'.length) : content.slice('<thinking>'.length, end)
		return body.trim().split('\n')[0] ?? ''
	}
	return content.split('\n')[0] ?? ''
}

/**
 * Tool label shown next to the icon in the collapsed row.
 * Returns `null` for message events (user / assistant / thinking) — their
 * collapsed preview is just the content, no label.
 */
export function deriveCollapsedLabel(event: ConversationEvent): string | null {
	if (event.eventType !== 'tool_call') return null
	return getMobileToolDisplayLabel(event)
}

interface ExpandedBodyInput<Msg> {
	readonly event: ConversationEvent
	readonly toolResult: ConversationEvent | undefined
	readonly workingDir: string | undefined
	readonly fileSnapshots: Record<string, string> | undefined
	readonly onOpenFile: ((filePath: string) => Msg) | undefined
	readonly key: string | undefined
}

const toolCallBody = <Msg>(h: Html.H<Msg>, input: ExpandedBodyInput<Msg>) => {
	const { event, toolResult, workingDir, fileSnapshots, onOpenFile, key } = input
	const toolResultContent = toolResult?.toolResultContent
	const normalized = event.toolName?.toLowerCase().replace(/_/g, '')
	// The inline NEEDS_APPROVAL badge is suppressed on mobile: the row header, the warm tint and the buttons carry it.
	const approvalStatus = event.approvalStatus === 'pending' ? undefined : event.approvalStatus
	const isCompleted = event.isCompleted
	const shared = { approvalStatus, isCompleted, toolResultContent }
	const withFile = { ...shared, workingDir, onOpenFile }

	switch (normalized) {
		case 'bash': {
			const bashInput = parseToolInput<BashToolInput>(event.toolInputJson)
			if (bashInput) {
				return BashToolCallContent(h, { key, props: { toolInput: bashInput, ...shared } })
			}
			break
		}
		case 'bashoutput': {
			const bashOutputInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
			return BashOutputToolCallContent(h, { toolInput: bashOutputInput || {}, isCompleted, toolResultContent })
		}
		case 'read': {
			const readInput = parseToolInput<ReadToolInput>(event.toolInputJson)
			if (readInput) {
				return ReadToolCallContent(h, { toolInput: readInput, ...withFile })
			}
			break
		}
		case 'write': {
			const writeInput = parseToolInput<WriteToolInput>(event.toolInputJson)
			if (writeInput) {
				return WriteToolCallContent(h, {
					toolInput: writeInput,
					...withFile,
					fileSnapshot: fileSnapshots?.[writeInput.file_path],
				})
			}
			break
		}
		case 'edit': {
			const editInput = parseToolInput<EditToolInput>(event.toolInputJson)
			if (editInput) {
				return EditToolCallContent(h, { toolInput: editInput, ...withFile })
			}
			break
		}
		case 'multiedit': {
			const multiEditInput = parseToolInput<MultiEditToolInput>(event.toolInputJson)
			if (multiEditInput) {
				return MultiEditToolCallContent(h, { toolInput: multiEditInput, ...withFile })
			}
			break
		}
		case 'applypatch': {
			const applyPatchInput = parseToolInput<ApplyPatchToolInput>(event.toolInputJson)
			if (applyPatchInput) {
				return ApplyPatchToolCallContent(h, { toolInput: applyPatchInput, ...withFile })
			}
			break
		}
		case 'grep': {
			const grepInput = parseToolInput<GrepToolInput>(event.toolInputJson)
			if (grepInput) {
				return GrepToolCallContent(h, { toolInput: grepInput, ...shared })
			}
			break
		}
		case 'glob': {
			const globInput = parseToolInput<GlobToolInput>(event.toolInputJson)
			if (globInput) {
				return GlobToolCallContent(h, { toolInput: globInput, ...shared })
			}
			break
		}
		case 'ls':
		case 'list': {
			const lsInput = parseToolInput<LSToolInput>(event.toolInputJson)
			if (lsInput) {
				return LSToolCallContent(h, { toolInput: lsInput, ...shared })
			}
			break
		}
		case 'agent':
		case 'task': {
			const taskInput = parseToolInput<TaskToolInput>(event.toolInputJson)
			if (taskInput) {
				return TaskToolCallContent(h, { toolInput: taskInput, ...shared })
			}
			break
		}
		case 'todowrite': {
			const todoInput = parseToolInput<TodoWriteToolInput>(event.toolInputJson)
			if (todoInput) {
				return TodoWriteToolCallContent(h, { toolInput: todoInput, ...shared })
			}
			break
		}
		case 'websearch': {
			const webSearchInput = parseToolInput<WebSearchToolInput>(event.toolInputJson)
			if (webSearchInput) {
				return WebSearchToolCallContent(h, { toolInput: webSearchInput, ...shared })
			}
			break
		}
		case 'webfetch': {
			const webFetchInput = parseToolInput<WebFetchToolInput>(event.toolInputJson)
			if (webFetchInput) {
				return WebFetchToolCallContent(h, { toolInput: webFetchInput, ...shared })
			}
			break
		}
		case 'notebookread': {
			const notebookReadInput = parseToolInput<NotebookReadToolInput>(event.toolInputJson)
			if (notebookReadInput) {
				return NotebookReadToolCallContent(h, { toolInput: notebookReadInput, ...shared })
			}
			break
		}
		case 'notebookedit': {
			const notebookEditInput = parseToolInput<NotebookEditToolInput>(event.toolInputJson)
			if (notebookEditInput) {
				return NotebookEditToolCallContent(h, { toolInput: notebookEditInput, ...shared })
			}
			break
		}
		case 'exitplanmode': {
			const exitPlanInput = parseToolInput<ExitPlanModeToolInput>(event.toolInputJson)
			if (exitPlanInput) {
				return ExitPlanModeToolCallContent(h, { toolInput: exitPlanInput, ...shared })
			}
			break
		}
		case 'skill': {
			const skillInput = parseToolInput<SkillToolInput>(event.toolInputJson)
			if (skillInput?.skill) {
				const rpiSkill = RPI_SKILL_BY_NAME.get(skillInput.skill)
				if (rpiSkill) {
					return RpiSkillToolCallContent(h, { skillInput, color: getLabelColor(rpiSkill.label.name) })
				}
			}
			const unknownSkillInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
			return UnknownToolCallContent(h, {
				toolName: event.toolName,
				toolInput: unknownSkillInput || undefined,
				isCompleted,
				toolResultContent,
			})
		}
		default: {
			if (event.toolName?.startsWith('mcp__')) {
				return mcpBody(h, event, shared, event.toolName)
			}
			const unknownInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
			return UnknownToolCallContent(h, {
				toolName: event.toolName,
				toolInput: unknownInput || undefined,
				isCompleted,
				toolResultContent,
			})
		}
	}
	// A tool-specific input that did not parse
	const unknownInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
	return UnknownToolCallContent(h, {
		toolName: event.toolName,
		toolInput: unknownInput || undefined,
		isCompleted,
		toolResultContent: toolResult?.toolResultContent,
	})
}

const mcpBody = <Msg>(
	h: Html.H<Msg>,
	event: ConversationEvent,
	shared: {
		readonly approvalStatus: ConversationEvent['approvalStatus']
		readonly isCompleted: boolean | undefined
		readonly toolResultContent: string | undefined
	},
	toolName: string,
) => {
	const { method } = parseMcpToolName(toolName)
	const { approvalStatus, isCompleted, toolResultContent } = shared
	const commentCommon = { approvalStatus, isCompleted, toolResultContent: parseMcpTextContent(toolResultContent) }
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
	const mcpInput = parseToolInput<Record<string, unknown>>(event.toolInputJson)
	return MCPToolCallContent(h, {
		toolName,
		toolInput: mcpInput || {},
		approvalStatus,
		isCompleted,
		toolResultContent,
	})
}

const expandedBody = <Msg>(h: Html.H<Msg>, input: ExpandedBodyInput<Msg>) => {
	const { event, key } = input
	if (event.eventType === 'tool_call') {
		return toolCallBody(h, input)
	}
	if (event.role === 'user') {
		return UserMessageContent(h, { key, content: event.content || '' })
	}
	if (event.role === 'assistant') {
		return AssistantMessageContent(h, { key, content: event.content || '', isThinking: isThinkingEvent(event) })
	}
	return UnknownMessageContent(h)
}

const collapsedText = <Msg>(h: Html.H<Msg>, event: ConversationEvent) => {
	const label = deriveCollapsedLabel(event)
	if (!label) {
		return deriveCollapsedPreview(event)
	}
	return [
		h.span.class('font-medium').children(label),
		h.span.class('mx-1.5 text-muted-foreground/50').children('·'),
		h.span.children(deriveCollapsedPreview(event)),
	]
}

const approvalButtons = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly event: ConversationEvent
		readonly approvableSuggestions: PermissionUpdate[]
		readonly isApproving: boolean
		readonly isDenying: boolean
		readonly onApprove: (approvalId: string) => Msg
		readonly onDeny: (approvalId: string) => Msg
		readonly onApproveWithSuggestions: (approvalId: string, applied: PermissionUpdate[]) => Msg
		readonly onCancelDeny: Msg
	},
) => {
	const { event, approvableSuggestions, isApproving, isDenying } = input
	const approvalId = event.approvalId
	if (isDenying) {
		return [
			h.div
				.class('flex w-full items-center gap-1.5 text-xs text-[var(--terminal-error)]')
				.children(
					Icon(h, 'MessageCircleX', MessageCircleX, { class: 'h-3.5 w-3.5 shrink-0' }),
					'Add feedback in the composer below, then tap Deny.',
				),
			Button(h, { size: 'sm', variant: 'outline', class: 'flex-1 cursor-pointer' })
				.on('click', () => input.onCancelDeny)
				.children('Cancel'),
		]
	}
	return [
		Button(h, { size: 'sm', variant: isApproving ? 'outline' : 'default', class: 'flex-1 cursor-pointer' })
			.disabled(isApproving)
			.on('click', () => (approvalId ? input.onApprove(approvalId) : undefined))
			.children(
				isApproving
					? [Icon(h, 'LoaderCircle', LoaderCircle, { class: 'w-3 h-3 mr-1 animate-spin' }), 'Approving…']
					: 'Approve',
			),
		Button(h, { size: 'sm', variant: 'destructive', class: 'flex-1 cursor-pointer' })
			.disabled(isApproving)
			.on('click', () => (approvalId ? input.onDeny(approvalId) : undefined))
			.children('Deny'),
		approvableSuggestions.length > 0 &&
			Button(h, { size: 'sm', variant: 'outline', class: 'w-full cursor-pointer text-xs' })
				.disabled(isApproving)
				.on('click', () =>
					approvalId ? input.onApproveWithSuggestions(approvalId, approvableSuggestions) : undefined,
				)
				.children("Approve & don't ask again"),
	]
}

// The port of `MobileMessageRow`. `onApprove`, `onDeny`, `onApproveWithSuggestions` and `onOpenFile` take what the React
// callbacks took and return the parent's message; `onToggleExpand` and `onCancelDeny` are the messages themselves.
// `key` goes to the row's own child components (avatar, markdown, bash), so give each row of a list its event id.
// A click on a control inside the row does not also toggle it: the host gives an event to the innermost handler only.
// `MobileMessageRow(h, { key: event.id, event, toolResult, isExpanded, onToggleExpand: ToggledRow(), onApprove: (approvalId) => ..., ... })`.
export const MobileMessageRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly event: ConversationEvent
		readonly toolResult?: ConversationEvent | undefined
		readonly workingDir?: string | undefined
		readonly fileSnapshots?: Record<string, string> | undefined
		readonly onOpenFile?: ((filePath: string) => Msg) | undefined
		readonly onApprove: (approvalId: string) => Msg
		readonly onDeny: (approvalId: string) => Msg
		/** Approve while persisting the tool's "don't ask again" suggestions. */
		readonly onApproveWithSuggestions: (approvalId: string, applied: PermissionUpdate[]) => Msg
		/** Hide Approve/Deny for viewers without approval permission. The pending indicator stays. */
		readonly approvalActionsHidden?: boolean | undefined
		readonly isApproving?: boolean | undefined
		/** True when THIS row's approval is in deny-feedback mode (composer open). */
		readonly isDenying?: boolean | undefined
		readonly onCancelDeny: Msg
		readonly showSenderName?: boolean | undefined
		readonly isExpanded: boolean
		readonly onToggleExpand: Msg
	},
) => {
	const {
		key,
		event,
		toolResult,
		workingDir,
		fileSnapshots,
		onOpenFile,
		approvalActionsHidden = false,
		isApproving = false,
		isDenying = false,
		showSenderName = false,
		isExpanded,
		onToggleExpand,
	} = input
	const isPendingApproval = event.approvalStatus === 'pending' && !!event.approvalId
	const approvableSuggestions = isPendingApproval
		? (parseSuggestions(event.suggestions) ?? []).filter((suggestion) => suggestion.type !== 'setMode')
		: []

	const sender = event.sender
	const isUserMessage = event.eventType !== 'tool_call' && event.role === 'user'
	if (isUserMessage) {
		return h.div.class('flex justify-end px-4 py-2').children(
			sender &&
				Avatar(h, {
					key,
					props: { src: sender.profilePictureUrl },
					view: (avatar) =>
						AvatarRoot(h, avatar, { class: 'mr-2 mt-1 h-6 w-6 shrink-0' })
							.attr('title', sender.displayName)
							.children(
								AvatarImage(h, avatar, { alt: sender.displayName }),
								AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(sender.initials),
							),
				}),
			h.div
				.class(
					'max-w-[85%] min-w-0 overflow-hidden bg-muted px-3.5 py-2.5 text-foreground [&_pre]:max-w-full [&_.prose-terminal]:pb-0',
				)
				.children(
					showSenderName &&
						sender &&
						h.div.class('mb-1 text-[10px] font-medium text-muted-foreground').children(sender.displayName),
					UserMessageContent(h, { key, content: event.content || '' }),
				),
		)
	}

	const isAssistantMessage = event.eventType !== 'tool_call' && event.role === 'assistant' && !isThinkingEvent(event)
	const interactive = !isAssistantMessage
	const expanded = isAssistantMessage || isExpanded

	const header = h.div
		.attrs({ role: interactive ? 'button' : undefined, tabindex: interactive ? '0' : undefined })
		.class(
			cn(
				'flex items-start gap-2 px-4 py-3 min-h-[48px]',
				interactive && 'cursor-pointer hover:bg-accent/5 active:bg-accent/10 transition-colors',
			),
		)
	const headerWithHandlers = interactive
		? header
				.on('click', () => onToggleExpand)
				.on(
					'keydown',
					({ key: pressed }) => (pressed === 'Enter' || pressed === ' ' ? onToggleExpand : undefined),
					{
						preventDefault: true,
					},
				)
		: header

	return h.div.class(cn('bg-background', isPendingApproval && 'bg-[var(--terminal-warning)]/5')).children(
		headerWithHandlers.children(
			h.div.class('mt-0.5').children(
				EventIcon(h, {
					type: event.eventType,
					role: event.role,
					toolName: event.toolName,
					isCompleted: event.isCompleted,
					isThinking: isThinkingEvent(event),
					size: 'sm',
				}),
			),
			h.div
				.class('flex-1 min-w-0')
				.children(
					expanded
						? expandedBody(h, { event, toolResult, workingDir, fileSnapshots, onOpenFile, key })
						: h.p.class('text-sm text-foreground truncate').children(collapsedText(h, event)),
				),
			isPendingApproval &&
				h.div
					.class('shrink-0 flex items-center mt-0.5')
					.attrs({ 'aria-label': 'Needs approval', title: 'Needs approval' })
					.children(
						Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4 text-[var(--terminal-warning)]' }),
					),
			interactive &&
				h.div.class('shrink-0 flex items-center mt-0.5').children(
					Icon(h, 'ChevronDown', ChevronDown, {
						class: cn('h-4 w-4 text-muted-foreground transition-transform', !isExpanded && '-rotate-90'),
					}),
				),
		),
		expanded &&
			isPendingApproval &&
			!approvalActionsHidden &&
			h.div.class('flex flex-wrap gap-2 px-4 pb-3').children(
				approvalButtons(h, {
					event,
					approvableSuggestions,
					isApproving,
					isDenying,
					onApprove: input.onApprove,
					onDeny: input.onDeny,
					onApproveWithSuggestions: input.onApproveWithSuggestions,
					onCancelDeny: input.onCancelDeny,
				}),
			),
	)
}
