import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WorkingBlockRow as WorkingBlockRowUi } from './WorkingBlockRow.ui'

/** One subagent launched inside a working block — rendered as a tree line under the header. */
export interface WorkingBlockAgentLine {
	eventId: string
	name: string
	description: string
	isCompleted: boolean
	hasPendingApproval: boolean
}

/** A contiguous run of thinking/tool-call root events collapsed into one row. */
export interface WorkingBlock {
	/** Stable id (`work-<first event id>`); also used as the focus/navigation id. */
	id: string
	events: ConversationEvent[]
	toolCallCount: number
	durationMs: number
	latestToolCall: ConversationEvent | null
	agentLines: WorkingBlockAgentLine[]
	hasPendingApproval: boolean
}

/**
 * Collapsed header for a "working" block: a subtle one-liner ("Worked for Ns"),
 * the live latest tool call while the tail block is still running, and one tree
 * line per subagent. Expanding (click or h/l) reveals the constituent rows in
 * the same nested style as expanded agent groups.
 */
export const WorkingBlockRow: FC<{
	block: WorkingBlock
	isExpanded: boolean
	/** True for the tail block of a running session — renders "Working…" plus the live tool call. */
	isActive: boolean
	shouldIgnoreMouseEvent?: () => boolean
}> = ({ block, isExpanded, isActive, shouldIgnoreMouseEvent }) => (
	<Island component={WorkingBlockRowUi} props={{ block, isExpanded, isActive, shouldIgnoreMouseEvent }} />
)
