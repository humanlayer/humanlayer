import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import type { GitHubConnectReason } from './GitHubConnectPrompt'
import { WiredGitHubConnectPrompt as WiredGitHubConnectPromptUi } from './WiredGitHubConnectPrompt.ui'

export const WiredGitHubConnectPrompt: FC<{
	reason: GitHubConnectReason
	isAdmin: boolean
	repositories?: readonly string[]
}> = ({ reason, isAdmin, repositories }) => (
	<Island component={WiredGitHubConnectPromptUi} props={{ reason, isAdmin, repositories }} />
)
