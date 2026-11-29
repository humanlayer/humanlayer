import type { FC } from 'react'
import { Island } from '../../effect-ui/Island'
import { ConversationStream as ConversationStreamUi } from './conversation-stream.ui'
import type { AgentEventGroup, ConversationEvent } from './types'

export interface ConversationStreamProps {
	events: ConversationEvent[]
	agentGroups?: Map<string, AgentEventGroup>
	toolResultsByKey?: Record<string, ConversationEvent>
	workingDir?: string

	// Focus state
	focusedEventId?: string | null
	onFocusChange?: (eventId: string | null, source: 'mouse' | 'keyboard') => void
	shouldIgnoreMouseEvent?: () => boolean

	// Task expansion
	expandedAgents?: Set<string>
	onToggleAgentGroup?: (agentId: string) => void

	// Modal expansion
	onRequestModal?: (toolCall: ConversationEvent, toolResult?: ConversationEvent) => void

	// File operations
	onOpenFile?: (filePath: string) => void

	// Approval handlers
	onApprove?: (approvalId: string) => void
	onDeny?: (approvalId: string, reason: string) => void
	onStartDeny?: (approvalId: string) => void
	onCancelDeny?: () => void
	/** Called when DENY button is clicked in denying mode */
	onSubmitDeny?: () => void
	approvingApprovalId?: string | null
	denyingApprovalId?: string | null
	/** Whether there's text in the denial feedback input (enables DENY button) */
	hasDenyFeedback?: boolean

	// Copy handler for message content
	onCopy?: (content: string) => void

	// Styling
	className?: string
}

export const ConversationStream: FC<ConversationStreamProps> = ({
	events,
	agentGroups,
	toolResultsByKey,
	workingDir,
	focusedEventId,
	onFocusChange,
	shouldIgnoreMouseEvent,
	expandedAgents,
	onToggleAgentGroup,
	onRequestModal,
	onOpenFile,
	onApprove,
	onStartDeny,
	onCancelDeny,
	onSubmitDeny,
	approvingApprovalId,
	denyingApprovalId,
	hasDenyFeedback,
	onCopy,
	className,
}) => (
	<Island
		component={ConversationStreamUi}
		props={{
			events,
			agentGroups,
			toolResultsByKey,
			workingDir,
			focusedEventId,
			shouldIgnoreMouseEvent,
			expandedAgents,
			canRequestModal: onRequestModal !== undefined,
			canOpenFile: onOpenFile !== undefined,
			canApprove: !!(onApprove && onStartDeny),
			canCancelDeny: onCancelDeny !== undefined,
			canSubmitDeny: onSubmitDeny !== undefined,
			canCopy: onCopy !== undefined,
			approvingApprovalId,
			denyingApprovalId,
			hasDenyFeedback,
			className,
		}}
		onEmit={(event) => {
			if (event._tag === 'EnteredPointer') {
				onFocusChange?.(event.eventId, 'mouse')
			} else if (event._tag === 'LeftPointer') {
				onFocusChange?.(null, 'mouse')
			} else if (event._tag === 'RequestedToggleAgentGroup') {
				onToggleAgentGroup?.(event.agentId)
			} else if (event._tag === 'RequestedModal') {
				onRequestModal?.(event.toolCall, event.toolResult)
			} else if (event._tag === 'RequestedOpenFile') {
				onOpenFile?.(event.filePath)
			} else if (event._tag === 'RequestedApprove') {
				onApprove?.(event.approvalId)
			} else if (event._tag === 'RequestedStartDeny') {
				onStartDeny?.(event.approvalId)
			} else if (event._tag === 'RequestedCancelDeny') {
				onCancelDeny?.()
			} else if (event._tag === 'RequestedSubmitDeny') {
				onSubmitDeny?.()
			} else if (event._tag === 'RequestedCopy') {
				onCopy?.(event.content)
			}
		}}
	/>
)
