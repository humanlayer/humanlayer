import { Island } from '@humanlayer/ui/effect-ui/Island'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'
import { useOptionalSessionDiff } from '@/components/session-detail/session-diff-context'
import { useSessionUiStore } from '@/hooks/stores/sessionUiStore'

import {
	SessionConversationPanel as SessionConversationPanelUi,
	SessionConversationPanelEvents,
} from './SessionConversationPanel.ui'

/**
 * The conversation card on the session detail page: info bar, the virtualized
 * conversation stream (or syncing placeholder), the floating pending-approval
 * and next-step indicators, and the running status bar.
 */
export function SessionConversationPanel() {
	const sessionDetail = useSessionDetail()
	const taskDiffReview = useOptionalSessionDiff()
	const toggleTaskTerminal = useSessionUiStore((state) => state.toggleTaskTerminal)

	return (
		<Island
			component={SessionConversationPanelUi}
			props={{ sessionDetail, taskDiffReview }}
			onEmit={(event) =>
				SessionConversationPanelEvents.match(event, {
					RequestedToggleTerminal: () => toggleTaskTerminal(),
					RequestedScrollToPendingApproval: () => sessionDetail.nextStep.handleScrollToPendingApproval(),
					RequestedScrollToNextStep: () => sessionDetail.nextStep.handleScrollToNextStep(),
				})
			}
		/>
	)
}
