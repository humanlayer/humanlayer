import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import {
	createToolResultsByKey,
	parseContextCompaction,
	parseContextCompactionSummary,
} from '@humanlayer/ui/components/conversation-stream'
import { Effect } from 'effect'

import type { RunningSubAgent } from '@/components/InterruptConfirmDialog.ui'
import { useExpansionStore } from '@/hooks/stores/expansionStore'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { getSenderPresentation, hasMultipleResolvedSenders } from '@/lib/sender-presentation'
import { getCurrentTurnEventIds } from '@/utils/current-turn'
import { getNextStepButtonLabel } from '@/utils/next-step-labels'
import { bigintToNumber } from '@/utils/session-transforms'
import { isSyntheticSkillPromptMessage, mapSyntheticSkillPromptsToToolResults } from '@/utils/sidebar-transforms'

import { agentGrouping } from './useAgentGrouping.ui'

/**
 * Minimal row shape for events coming from Electric SQL / TanStack DB useLiveQuery.
 * Only includes fields accessed by the event transform and derived state.
 */
export interface EventRow {
	id: string
	session_id: string
	event_type: string
	role: string
	content: string | null
	tool_call_id: string | null
	tool_name: string | null
	tool_input_json: unknown
	tool_result_for_id: string | null
	tool_result_content: string | null
	parent_tool_use_id: string | null
	created_at: bigint | number | string | Date | null
	next_step_suggestion?: unknown
	user_id?: string | null
}

export interface ApprovalRow {
	id: string
	tool_use_id: string | null
	status: string
	suggestions: unknown
}

// `useSessionEvents(...)` as one pure function over the rows the owner holds in its Model (the events and approvals
// live queries, the queued message user ids and the org members map). Call it in `view`; the hook's `useMemo`s were
// plain code. It returns everything the hook returned except `toggleAgentGroup`, which is `toggleAgentGroup(id)`
// below, run as a Command.

export interface SessionEventsInput {
	readonly eventsQueryData: EventRow[] | undefined
	readonly approvalsQueryData: ApprovalRow[] | undefined
	readonly queuedMessageUserIds: Array<string | null>
	readonly membersMap: Map<string, OrgMember>
}

// `toggleAgentGroup`: the hook returned the expansion store's stable action, with no subscription to it.
export const toggleAgentGroup = (agentId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useExpansionStore.getState().toggle(agentId)
	})

const toolInputJsonOf = (value: unknown): string | undefined => {
	if (!value) {
		return undefined
	}
	return typeof value === 'string' ? value : JSON.stringify(value)
}

// Handle dual format from Electric (string or object); SAFETY: the column holds a NextStepSuggestion either way.
const nextStepSuggestionOf = (value: unknown): ConversationEvent['nextStepSuggestion'] => {
	if (!value) {
		return undefined
	}
	return typeof value === 'string' ? JSON.parse(value) : (value as ConversationEvent['nextStepSuggestion'])
}

const runningSubAgentOf = (
	toolId: string,
	group: { parentAgent: ConversationEvent; toolCallCount: number },
): RunningSubAgent => {
	let displayName = 'Agent'
	let description = ''
	try {
		const agentInput = JSON.parse(group.parentAgent.toolInputJson || '{}')
		displayName = agentInput.subagent_type || 'Agent'
		description = agentInput.description || ''
	} catch {
		/* ignore parse errors */
	}
	return { id: toolId, displayName, description, toolCallCount: group.toolCallCount }
}

export const sessionEvents = ({
	eventsQueryData,
	approvalsQueryData,
	queuedMessageUserIds,
	membersMap,
}: SessionEventsInput) => {
	const eventSenderIds = (eventsQueryData ?? []).map((event) => event.user_id)
	const allSenderIds = [...eventSenderIds, ...queuedMessageUserIds]
	const showSenderNames = hasMultipleResolvedSenders(allSenderIds, membersMap)
	// Shared stream-to-saved membership comes from every raw row, before system,
	// synthetic-prompt or collapsed-group filtering. Never substitute visible IDs.
	const savedEventIds: ReadonlySet<string> = new Set((eventsQueryData ?? []).map((event) => event.id))

	const approvalsByToolUseId = new Map<string, { id: string; status: string; suggestions: unknown }>()
	for (const a of approvalsQueryData ?? []) {
		if (a.tool_use_id) {
			approvalsByToolUseId.set(a.tool_use_id, { id: a.id, status: a.status, suggestions: a.suggestions })
		}
	}

	// Tool call IDs that have results (from raw DB data): derives isCompleted for tool_call events.
	const completedToolIds = new Set<string>()
	for (const e of eventsQueryData ?? []) {
		if (e.event_type === 'tool_result' && e.tool_result_for_id) {
			completedToolIds.add(e.tool_result_for_id)
		}
	}

	// Compaction summaries ride along their boundary row instead of taking a row
	// of their own: the boundary renders them on demand.
	const compactionSummaries = new Map<string, string>()
	for (const e of eventsQueryData ?? []) {
		if (e.event_type !== 'system') {
			continue
		}
		const summary = parseContextCompactionSummary({ eventType: 'system', content: e.content ?? undefined })
		if (summary) {
			compactionSummaries.set(summary.boundaryEventId, summary.summary)
		}
	}

	// Sort by created_at so forked sessions (copied history keeps its original timestamps) stay chronological.
	// System events are dropped except context-compaction boundaries, which render as a divider.
	const visibleEventRows = (eventsQueryData ?? [])
		.filter(
			(e) =>
				e.event_type !== 'system' ||
				parseContextCompaction({ eventType: 'system', content: e.content ?? undefined }) !== null,
		)
		.sort((a, b) => {
			const aTime = bigintToNumber(a.created_at) ?? 0
			const bTime = bigintToNumber(b.created_at) ?? 0
			return aTime - bTime
		})
	const events: ConversationEvent[] = visibleEventRows.map((e) => {
		const senderMember = e.user_id ? membersMap.get(e.user_id) : undefined
		const sender = getSenderPresentation(senderMember)
		return {
			id: e.id, // Use database UUID for consistent IDs across navigation and rendering
			sessionId: e.session_id,
			eventType: e.event_type as ConversationEvent['eventType'],
			role: e.role as ConversationEvent['role'],
			content: e.content ?? undefined,
			sender,
			toolId: e.tool_call_id ?? undefined,
			toolName: e.tool_name ?? undefined,
			toolInputJson: toolInputJsonOf(e.tool_input_json),
			toolResultForId: e.tool_result_for_id ?? undefined,
			toolResultContent: e.tool_result_content ?? undefined,
			parentToolUseId: e.parent_tool_use_id ?? undefined,
			isCompleted:
				e.event_type === 'tool_call' && e.tool_call_id ? completedToolIds.has(e.tool_call_id) : undefined,
			approvalId: approvalsByToolUseId.get(e.tool_call_id ?? '')?.id ?? undefined,
			approvalStatus:
				(approvalsByToolUseId.get(e.tool_call_id ?? '')?.status as ConversationEvent['approvalStatus']) ??
				undefined,
			suggestions: approvalsByToolUseId.get(e.tool_call_id ?? '')?.suggestions ?? undefined,
			createdAt: new Date(bigintToNumber(e.created_at) ?? Date.now()),
			nextStepSuggestion: nextStepSuggestionOf(e.next_step_suggestion),
		}
	})

	const toolResultsByKey = mapSyntheticSkillPromptsToToolResults(events, createToolResultsByKey(events))
	const currentTurnEventIds = getCurrentTurnEventIds(events)

	const { agentGroups, rootEvents: unfilteredRootEvents, hasSubAgents } = agentGrouping(events, toolResultsByKey)

	/*
	 * HACK: Hide synthetic skill prompt injection messages from the UI.
	 *
	 * When a skill is invoked via the Skill tool, Claude Code and CodeLayer inject a synthetic
	 * user message containing the skill's SKILL.md content and arguments. The Claude SDK marks
	 * these with `isSynthetic: true`, but we don't currently store that flag in the database, so
	 * we detect them by content shape instead. We only hide TOP-LEVEL skill prompts: skill
	 * prompts inside subagent calls remain visible for debugging nested agent flows.
	 */
	const rootEvents = unfilteredRootEvents.filter(
		(e) => !(e.role === 'user' && e.eventType === 'message' && isSyntheticSkillPromptMessage(e.content)),
	)

	// Running sub-agents for the interrupt confirmation dialog.
	const runningSubAgents: RunningSubAgent[] = [...agentGroups.entries()]
		.filter(([, g]) => !g.parentAgent.isCompleted)
		.map(([toolId, g]) => runningSubAgentOf(toolId, g))

	const pendingApprovalEventIds = events.filter((e) => e.approvalStatus === 'pending').map((e) => e.id)
	const hasPendingApprovals = pendingApprovalEventIds.length > 0
	const nextStepEventIds = events
		.filter((e) => e.nextStepSuggestion?.extraction.type === 'next_step_found')
		.map((e) => e.id)

	// Label for the most recent next step (for the indicator beacon).
	const lastNextStepEvent = [...events]
		.reverse()
		.find((e) => e.nextStepSuggestion?.extraction.type === 'next_step_found')
	const mostRecentNextStepLabel =
		lastNextStepEvent?.nextStepSuggestion?.extraction.type === 'next_step_found'
			? getNextStepButtonLabel(lastNextStepEvent.nextStepSuggestion.extraction.nextStepType)
			: undefined

	// Database event count: only actual events from Electric SQL, not expanded UI state.
	const databaseEventCount = eventsQueryData?.length ?? 0

	return {
		savedEventIds,
		events,
		compactionSummaries,
		toolResultsByKey,
		currentTurnEventIds,
		agentGroups,
		rootEvents,
		hasSubAgents,
		runningSubAgents,
		pendingApprovalEventIds,
		hasPendingApprovals,
		nextStepEventIds,
		mostRecentNextStepLabel,
		databaseEventCount,
		showSenderNames,
	}
}
