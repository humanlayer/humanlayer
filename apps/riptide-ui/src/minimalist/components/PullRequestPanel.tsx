import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	PullRequestDetail as PullRequestDetailPort,
	PullRequestDetailEvents,
	PullRequestPanel as PullRequestPanelPort,
	PullRequestPanelEvents,
} from '@/minimalist/components/PullRequestPanel.ui'
import { useUi } from '@/minimalist/lib/ui-state'

export function PullRequestPanel({ taskId, sessionId }: { taskId: string; sessionId: string | null }) {
	const { showToast } = useUi()
	return (
		<Island
			component={PullRequestPanelPort}
			props={{ taskId, sessionId }}
			onEmit={(event) => PullRequestPanelEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}

/** A PR's checks, reviews and merge controls. The fix-it buttons ask the agent in `sessionId`, if there is one. */
export function PullRequestDetail({
	taskId,
	sessionId,
	branch,
	pullRequest,
}: {
	taskId: string
	sessionId: string | null
	branch: PullRequestBranch
	pullRequest: NonNullable<PullRequestBranch['pullRequest']>
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={PullRequestDetailPort}
			props={{ taskId, sessionId, branch, pullRequest }}
			islandKey={`pull-request-detail-${taskId}-${branch.branch}`}
			onEmit={(event) => PullRequestDetailEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}
