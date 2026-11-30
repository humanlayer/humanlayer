import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AskCard as AskCardUi, AskCardEvents, type PendingApproval } from '@/minimalist/components/AskCard.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Everything the agent waits on docks here, above the composer: tool approvals,
 * AskUserQuestion, and plan review. One pending item at a time, oldest first.
 */
export function AskCard({
	approval,
	total,
	onDenyWithFeedback,
}: {
	approval: PendingApproval
	total: number
	onDenyWithFeedback: (approvalId: string, what: string) => void
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={AskCardUi}
			props={{ approval, total }}
			islandKey={`ask-card-${approval.id}`}
			onEmit={(event) =>
				AskCardEvents.match(event, {
					RequestedDenyWithFeedback: ({ approvalId, what }) => onDenyWithFeedback(approvalId, what),
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
