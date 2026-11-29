import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { pullRequestBranchKey, pullRequestScopeKey } from './pull-request-branch'
import { WiredGitHubRepoSection as WiredGitHubRepoSectionUi } from './WiredGitHubRepoSection.ui'

export interface WiredGitHubRepoSectionProps {
	scope: PullRequestScope
	branch: PullRequestBranch
	hideRepoHeader: boolean
	/** How the tab's branch list wants the section to start: open for the session's current branches only. */
	preferOpen: boolean
	/** The session a send goes to; null on a task page, which has none. */
	deliverySessionId: string | null
}

export const WiredGitHubRepoSection: FC<WiredGitHubRepoSectionProps> = ({
	scope,
	branch,
	hideRepoHeader,
	preferOpen,
	deliverySessionId,
}) => (
	<Island
		component={WiredGitHubRepoSectionUi}
		props={{ scope, branch, hideRepoHeader, preferOpen, deliverySessionId }}
		islandKey={`wired-github-repo-section-${pullRequestScopeKey(scope)}:${pullRequestBranchKey(branch)}`}
	/>
)
