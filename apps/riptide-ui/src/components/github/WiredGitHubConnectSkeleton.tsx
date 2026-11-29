import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WiredGitHubConnectSkeleton as WiredGitHubConnectSkeletonUi } from './WiredGitHubConnectSkeleton.ui'

export const WiredGitHubConnectSkeleton: FC<{ branch: PullRequestBranch; isAdmin: boolean }> = ({
	branch,
	isAdmin,
}) => (
	<Island
		component={WiredGitHubConnectSkeletonUi}
		props={{ repoFullName: branch.repoFullName, branch: branch.branch, isAdmin }}
	/>
)
