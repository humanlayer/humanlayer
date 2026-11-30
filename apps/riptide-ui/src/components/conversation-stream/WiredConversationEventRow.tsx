import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'
import { memo, useState } from 'react'

import { WiredGitHubPushCard } from '@/components/github/WiredGitHubPushCard'
import { useSessionDetail } from '@/components/session-detail/session-detail-context'

import { WiredConversationEventRow as WiredConversationEventRowUi } from './WiredConversationEventRow.ui'

export interface WiredConversationEventRowProps {
	eventId: string
	sessionId: string
	isGroupItem?: boolean
	/** Sequence-derived: false only for the first user message in the stream. */
	canForkFromMessage?: boolean
	presentation?: 'stream' | 'pinned-user-message'
	onPinnedUserMessageClick?: () => void
	/** Sequence-derived: true only for the session's most recent completed push, which carries the GitHub card. */
	showGitHubPushCard?: boolean
}

/**
 * Wired event row. The virtualized parent passes stable IDs and layout flags;
 * this leaf queries its event/result/approval and reads session actions from the
 * existing SessionDetailProvider.
 */
export const WiredConversationEventRow = memo(
	function WiredConversationEventRow({
		eventId,
		sessionId,
		isGroupItem = false,
		canForkFromMessage = true,
		presentation = 'stream',
		onPinnedUserMessageClick,
		showGitHubPushCard = false,
	}: WiredConversationEventRowProps) {
		const sessionDetail = useSessionDetail()
		// The card under a push is the row's sibling; the port reports which tool call it is.
		const [pushToolCallId, setPushToolCallId] = useState<string | null>(null)

		return (
			<>
				<Island
					component={WiredConversationEventRowUi}
					islandKey={`wired-event-row:${eventId}:${presentation}`}
					props={{
						eventId,
						sessionId,
						isGroupItem,
						canForkFromMessage,
						presentation,
						canClickPinnedUserMessage: !!onPinnedUserMessageClick,
						sessionDetail,
					}}
					onEmit={(event) =>
						Match.value(event).pipe(
							Match.tag('ClickedPinnedUserMessage', () => onPinnedUserMessageClick?.()),
							Match.tag('ChangedPushToolCall', ({ toolCallId }) => setPushToolCallId(toolCallId)),
							Match.exhaustive,
						)
					}
				/>
				{showGitHubPushCard && pushToolCallId ? (
					<WiredGitHubPushCard sessionId={sessionId} toolCallId={pushToolCallId} />
				) : null}
			</>
		)
	},
	(previous, next) =>
		previous.eventId === next.eventId &&
		previous.sessionId === next.sessionId &&
		previous.isGroupItem === next.isGroupItem &&
		previous.canForkFromMessage === next.canForkFromMessage &&
		previous.presentation === next.presentation &&
		previous.onPinnedUserMessageClick === next.onPinnedUserMessageClick &&
		previous.showGitHubPushCard === next.showGitHubPushCard,
)
