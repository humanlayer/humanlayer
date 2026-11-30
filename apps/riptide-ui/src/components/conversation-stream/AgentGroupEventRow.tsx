import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'
import { type FC, use } from 'react'

import { SessionDetailContext } from '@/components/session-detail/session-detail-context'

import { AgentGroupEventRow as AgentGroupEventRowUi } from './AgentGroupEventRow.ui'
import { type ConversationEventRowProps } from './ConversationEventRow'

export type { AgentEventGroup }

export interface AgentGroupEventRowProps extends Omit<
	ConversationEventRowProps,
	'event' | 'isApproving' | 'isDenying'
> {
	group: AgentEventGroup
	isExpanded: boolean
	onToggle: () => void
	toolResultsByKey: Record<string, ConversationEvent>
	focusedEventId: string | null
	approvingApprovalId: string | null
	denyingApprovalId: string | null
	isInterrupted: boolean
	isSessionActive: boolean
	isCurrentTurn: boolean
	renderChildren: boolean
}

export const AgentGroupEventRow: FC<AgentGroupEventRowProps> = ({
	group,
	isExpanded,
	onToggle,
	toolResultsByKey,
	isFocused,
	focusedEventId,
	onFocusChange,
	shouldIgnoreMouseEvent,
	approvingApprovalId,
	denyingApprovalId,
	isInterrupted,
	isSessionActive,
	isCurrentTurn,
	renderChildren,
	...rowProps
}) => {
	const sessionDetail = use(SessionDetailContext)

	return (
		<Island
			component={AgentGroupEventRowUi}
			islandKey={group.parentAgent.id}
			props={{
				group,
				isExpanded,
				toolResultsByKey,
				isFocused,
				focusedEventId,
				approvingApprovalId,
				denyingApprovalId,
				isInterrupted,
				isSessionActive,
				isCurrentTurn,
				renderChildren,
				sessionTaskId: sessionDetail?.session.task_id ?? null,
				shouldIgnoreMouseEvent,
				workingDir: rowProps.workingDir,
				fileSnapshots: rowProps.fileSnapshots,
				canRequestModal: !!rowProps.onRequestModal,
				canOpenFile: !!rowProps.onOpenFile,
				canApprove: !!(rowProps.onApprove && rowProps.onStartDeny),
				canApproveWithSuggestions: !!rowProps.onApproveWithSuggestions,
				canCancelDeny: !!rowProps.onCancelDeny,
				canSubmitDeny: !!rowProps.onSubmitDeny,
				hasDenyFeedback: rowProps.hasDenyFeedback,
				canCopy: !!rowProps.onCopy,
				canFork: !!rowProps.onForkFromMessage,
				canProceedToNextStep: !!rowProps.onProceedToNextStep,
				isNextStepHidden: rowProps.isNextStepHidden,
				nextStepVariant: rowProps.nextStepVariant,
				nextStepLabelOverride: rowProps.nextStepLabelOverride,
				nextStepDisabled: rowProps.nextStepDisabled,
				isApprovalActionsHidden: rowProps.isApprovalActionsHidden,
				canViewArtifact: !!rowProps.onViewArtifact,
				canShareArtifact: !!rowProps.onShareArtifact,
				presentation: rowProps.presentation,
				canClickPinnedUserMessage: !!rowProps.onPinnedUserMessageClick,
			}}
			onEmit={(emitted) =>
				Match.value(emitted).pipe(
					Match.tag('RequestedToggle', () => onToggle()),
					Match.tag('ChangedFocus', ({ eventId }) => onFocusChange(eventId, 'mouse')),
					Match.tag('RequestedModal', ({ toolCall, toolResult }) =>
						rowProps.onRequestModal?.(toolCall, toolResult),
					),
					Match.tag('RequestedOpenFile', ({ filePath }) => rowProps.onOpenFile?.(filePath)),
					Match.tag('RequestedApprove', ({ approvalId }) => void rowProps.onApprove?.(approvalId)),
					Match.tag(
						'RequestedApproveWithSuggestions',
						({ approvalId, applied }) => void rowProps.onApproveWithSuggestions?.(approvalId, applied),
					),
					Match.tag('RequestedStartDeny', ({ approvalId }) => rowProps.onStartDeny?.(approvalId)),
					Match.tag('RequestedCancelDeny', () => rowProps.onCancelDeny?.()),
					Match.tag('RequestedSubmitDeny', () => void rowProps.onSubmitDeny?.()),
					Match.tag('RequestedCopy', ({ content }) => rowProps.onCopy?.(content)),
					Match.tag('RequestedFork', ({ eventId }) => rowProps.onForkFromMessage?.(eventId)),
					Match.tag('RequestedNextStep', ({ eventId, suggestion }) =>
						rowProps.onProceedToNextStep?.(eventId, suggestion),
					),
					Match.tag('RequestedViewArtifact', () => rowProps.onViewArtifact?.()),
					Match.tag('RequestedShareArtifact', () => rowProps.onShareArtifact?.()),
					Match.tag('ClickedPinnedUserMessage', () => rowProps.onPinnedUserMessageClick?.()),
					Match.tag('RequestedOpenArtifact', ({ artifactId }) =>
						sessionDetail?.artifactPanel.handleArtifactClick(artifactId),
					),
					Match.exhaustive,
				)
			}
		/>
	)
}
