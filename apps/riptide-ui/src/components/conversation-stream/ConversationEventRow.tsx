import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'
import { type FC, use } from 'react'

import { SessionDetailContext } from '@/components/session-detail/session-detail-context'

import { ConversationEventRow as ConversationEventRowUi } from './ConversationEventRow.ui'

export interface ConversationEventRowProps {
	event: ConversationEvent
	toolResult?: ConversationEvent
	isFocused?: boolean
	isGroupItem?: boolean
	workingDir?: string
	fileSnapshots?: Record<string, string> // Map of file_path -> snapshot content

	// Focus management
	onFocusChange: (eventId: string | null, source: 'mouse' | 'keyboard') => void
	shouldIgnoreMouseEvent: () => boolean

	// Modal expansion
	onRequestModal?: (toolCall: ConversationEvent, toolResult?: ConversationEvent) => void

	// File operations
	onOpenFile?: (filePath: string) => void

	// Approval handlers
	onApprove?: (approvalId: string) => Promise<void>
	onApproveWithSuggestions?: (approvalId: string, applied: PermissionUpdate[]) => Promise<void>
	onDeny?: (approvalId: string, reason: string) => Promise<void>
	onStartDeny?: (approvalId: string) => void
	onCancelDeny?: () => void
	/** Called when DENY button is clicked (in denying mode, triggers form submission) */
	onSubmitDeny?: () => Promise<void>
	isApproving?: boolean
	isDenying?: boolean
	/** Whether there's text in the denial feedback input (enables DENY button) */
	hasDenyFeedback?: boolean

	// Copy handler for message content
	onCopy?: (content: string) => void

	// Fork handler for user messages
	onForkFromMessage?: (eventId: string) => void

	// Next step handler
	onProceedToNextStep?: (eventId: string, suggestion: NextStepSuggestion) => void
	/** When true, hide the next step button but keep assistant content visible */
	isNextStepHidden?: boolean
	/** Override the next step button variant */
	nextStepVariant?: 'loud-success-cta' | 'outline'
	/** Override the next step button label text */
	nextStepLabelOverride?: string
	/** When true, render the next step button in a disabled state */
	nextStepDisabled?: boolean

	/** When true, hide approve/deny buttons but keep approval content visible */
	isApprovalActionsHidden?: boolean
	/** Open the current artifact created by this completed tool call. */
	onViewArtifact?: () => void
	/** Open sharing for an eligible design artifact created by this tool call. */
	onShareArtifact?: () => void
	/** Select the row's stream or pinned-overlay presentation. */
	presentation?: 'stream' | 'pinned-user-message'
	/** Navigate from the pinned copy to its source row. */
	onPinnedUserMessageClick?: () => void
}

export const ConversationEventRow: FC<ConversationEventRowProps> = ({
	event,
	toolResult,
	isFocused = false,
	isGroupItem = false,
	workingDir,
	fileSnapshots,
	onFocusChange,
	shouldIgnoreMouseEvent,
	onRequestModal,
	onOpenFile,
	onApprove,
	onApproveWithSuggestions,
	onDeny: _onDeny,
	onStartDeny,
	onCancelDeny,
	onSubmitDeny,
	isApproving = false,
	isDenying = false,
	hasDenyFeedback = false,
	onCopy,
	onForkFromMessage,
	onProceedToNextStep,
	isNextStepHidden = false,
	nextStepVariant,
	nextStepLabelOverride,
	nextStepDisabled,
	isApprovalActionsHidden = false,
	onViewArtifact,
	onShareArtifact,
	presentation = 'stream',
	onPinnedUserMessageClick,
}) => {
	const sessionDetail = use(SessionDetailContext)

	return (
		<Island
			component={ConversationEventRowUi}
			islandKey={`${event.id}:${presentation}`}
			props={{
				event,
				toolResult,
				isFocused,
				isGroupItem,
				workingDir,
				fileSnapshots,
				sessionTaskId: sessionDetail?.session.task_id ?? null,
				shouldIgnoreMouseEvent,
				canRequestModal: !!onRequestModal,
				canOpenFile: !!onOpenFile,
				canApprove: !!(onApprove && onStartDeny),
				canApproveWithSuggestions: !!onApproveWithSuggestions,
				canCancelDeny: !!onCancelDeny,
				canSubmitDeny: !!onSubmitDeny,
				isApproving,
				isDenying,
				hasDenyFeedback,
				canCopy: !!onCopy,
				canFork: !!onForkFromMessage,
				canProceedToNextStep: !!onProceedToNextStep,
				isNextStepHidden,
				nextStepVariant,
				nextStepLabelOverride,
				nextStepDisabled,
				isApprovalActionsHidden,
				canViewArtifact: !!onViewArtifact,
				canShareArtifact: !!onShareArtifact,
				presentation,
				canClickPinnedUserMessage: !!onPinnedUserMessageClick,
			}}
			onEmit={(emitted) =>
				Match.value(emitted).pipe(
					Match.tag('ChangedFocus', ({ eventId }) => onFocusChange(eventId, 'mouse')),
					Match.tag('RequestedModal', () => onRequestModal?.(event, toolResult)),
					Match.tag('RequestedOpenFile', ({ filePath }) => onOpenFile?.(filePath)),
					Match.tag('RequestedApprove', ({ approvalId }) => void onApprove?.(approvalId)),
					Match.tag(
						'RequestedApproveWithSuggestions',
						({ approvalId, applied }) => void onApproveWithSuggestions?.(approvalId, applied),
					),
					Match.tag('RequestedStartDeny', ({ approvalId }) => onStartDeny?.(approvalId)),
					Match.tag('RequestedCancelDeny', () => onCancelDeny?.()),
					Match.tag('RequestedSubmitDeny', () => void onSubmitDeny?.()),
					Match.tag('RequestedCopy', ({ content }) => onCopy?.(content)),
					Match.tag('RequestedFork', ({ eventId }) => onForkFromMessage?.(eventId)),
					Match.tag('RequestedNextStep', ({ eventId, suggestion }) =>
						onProceedToNextStep?.(eventId, suggestion),
					),
					Match.tag('RequestedViewArtifact', () => onViewArtifact?.()),
					Match.tag('RequestedShareArtifact', () => onShareArtifact?.()),
					Match.tag('ClickedPinnedUserMessage', () => onPinnedUserMessageClick?.()),
					Match.tag('RequestedOpenArtifact', ({ artifactId }) =>
						sessionDetail?.artifactPanel.handleArtifactClick(artifactId),
					),
					Match.exhaustive,
				)
			}
		/>
	)
}
