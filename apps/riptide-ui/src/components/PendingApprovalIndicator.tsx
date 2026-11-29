import { Island } from '@humanlayer/ui/effect-ui/Island'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'

import { PendingApprovalIndicator as PendingApprovalIndicatorUi } from './PendingApprovalIndicator.ui'

/**
 * Floating indicator bar that appears when pending approvals are out of view.
 *
 * Visibility comes from `useEventInViewport` (via useSessionNextStep) so the
 * indicator and the A/D hotkey state machine share one source of truth.
 *
 * Place this component inside a relatively-positioned container (e.g., the Card
 * that wraps the ConversationStream).
 */
export function PendingApprovalIndicator() {
	const { session, conversation, nextStep } = useSessionDetail()
	return (
		<Island
			component={PendingApprovalIndicatorUi}
			props={{
				pendingCount: conversation.pendingApprovalEventIds.length,
				needsApproval: session.status === 'needs_approval',
				oldestInViewport: nextStep.oldestPendingApprovalInViewport,
			}}
			onEmit={() => nextStep.handleScrollToPendingApproval()}
		/>
	)
}
