import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'
import { useOptionalSessionDiff } from '@/components/session-detail/session-diff-context'

import { isGitPushToolCall, type PushDetectionEvent } from './push-detection'
import type { GitHubPushCardInput } from './useGitHubPushCardState'
import {
	WiredGitHubPushAttention as WiredGitHubPushAttentionUi,
	WiredGitHubPushCard as WiredGitHubPushCardUi,
} from './WiredGitHubPushCard.ui'

export const WiredGitHubPushCard: FC<GitHubPushCardInput> = ({ sessionId, toolCallId }) => {
	const { artifactPanel } = useSessionDetail()
	const taskDiffReview = useOptionalSessionDiff()
	return (
		<Island
			component={WiredGitHubPushCardUi}
			props={{ sessionId, toolCallId, artifactPanel, taskDiffReview }}
			islandKey={`github-push-card-${toolCallId}`}
		/>
	)
}

/** The stream's seat for the card: an event that is not the push it belongs under renders nothing. */
export const WiredGitHubPushCardForEvent: FC<{
	sessionId: string
	event: PushDetectionEvent & { toolId?: string }
	show: boolean
}> = ({ sessionId, event, show }) => {
	if (!show || !event.toolId || !isGitPushToolCall(event)) return null
	return <WiredGitHubPushCard sessionId={sessionId} toolCallId={event.toolId} />
}

/** Mounted outside the virtualized stream, where scrolling the push row away cannot unmount it. */
export const WiredGitHubPushAttention: FC<GitHubPushCardInput> = ({ sessionId, toolCallId }) => {
	const { artifactPanel } = useSessionDetail()
	return (
		<Island
			component={WiredGitHubPushAttentionUi}
			props={{
				sessionId,
				toolCallId,
				sidebarTab: artifactPanel.sidebarTab,
				isSidebarCollapsed: artifactPanel.isSidebarCollapsed,
			}}
			islandKey={`github-push-attention-${toolCallId}`}
		/>
	)
}
