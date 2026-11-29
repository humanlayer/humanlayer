import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import type { PrStatusStreamResult } from '@/hooks/session-detail/usePrStatusStream'

import type { EarlierPullRequest } from './EarlierPullRequests'
import { SessionGitHubPanel as SessionGitHubPanelUi, SessionGitHubPanelEvents } from './SessionGitHubPanel.ui'
import type { PrPromptDelivery } from './usePrPromptDelivery'

export const SessionGitHubPanel: FC<{
	scope: PullRequestScope
	prStatus: PrStatusStreamResult
	delivery: PrPromptDelivery | null
	deliverySessionId: string | null
	earlierPullRequests: readonly EarlierPullRequest[]
}> = ({ scope, prStatus, delivery, deliverySessionId, earlierPullRequests }) => (
	<Island
		component={SessionGitHubPanelUi}
		props={{
			scope,
			prStatus,
			delivery:
				delivery === null
					? null
					: {
							kind: delivery.kind,
							pending: delivery.pending,
							pendingSelection: delivery.pendingSelection,
							error: delivery.error,
						},
			deliverySessionId,
			earlierPullRequests,
		}}
		onEmit={(event) =>
			SessionGitHubPanelEvents.match(event, {
				RequestedSendChecks: ({ selection }) => delivery?.sendChecks(selection),
			})
		}
	/>
)
