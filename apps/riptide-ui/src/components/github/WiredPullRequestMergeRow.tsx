import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { CheckRowType, PullRequestMergeStateType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WiredPullRequestMergeRow as WiredPullRequestMergeRowUi } from './WiredPullRequestMergeRow.ui'

export interface WiredPullRequestMergeRowProps {
	/** The session or task the panel is open for; the server writes only within it. */
	scope: PullRequestScope
	repoFullName: string
	branch: string
	pullRequest: PullRequestRowType
	merge: PullRequestMergeStateType
	checks: CheckRowType[]
}

/**
 * The merge row on a live pull request: one mutation procedure behind every press. The server
 * writes GitHub's answer to the stream before it responds, so the row re-derives from the row
 * that arrives rather than from anything guessed here.
 */
export const WiredPullRequestMergeRow: FC<WiredPullRequestMergeRowProps> = ({
	scope,
	repoFullName,
	branch,
	pullRequest,
	merge,
	checks,
}) => (
	<Island
		component={WiredPullRequestMergeRowUi}
		props={{ scope, repoFullName, branch, pullRequest, merge, checks }}
	/>
)
