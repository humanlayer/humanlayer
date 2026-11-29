import type { GetGitHubStatusOutput } from '@humanlayer/riptide-api-contract/api/integrations/github/get-status'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'

import { pullRequestBranchKey } from '@/components/github/pull-request-branch'
import { useOpenPullRequestBarStore } from '@/hooks/stores/openPullRequestBarStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useRiptideApi } from '@/orpc/client'

import { WiredOpenPullRequestBar as WiredOpenPullRequestBarPort } from '../WiredOpenPullRequestBar.ui'
import { ReactWiredOpenPullRequestBar } from './ReactWiredOpenPullRequestBar.reference'

const meta = { title: 'Ports/WiredOpenPullRequestBar', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SESSION_ID = 'a1b2c3d4-0000-4000-8000-000000000001'
const TASK_ID = 'a1b2c3d4-0000-4000-8000-000000000002'

const branchOf = (repoFullName: string, branch: string): PullRequestBranch => ({
	repoFullName,
	branch,
	isCurrent: true,
	installed: true,
	sessionIds: [],
	pullRequest: null,
})

const APP = branchOf('humanlayer/humanlayer', 'eng-1234-fix-login')
const DOCS = branchOf('humanlayer/docs', 'eng-1234-docs')

interface Variant {
	readonly github: GetGitHubStatusOutput
	readonly branches: readonly PullRequestBranch[]
	readonly openCommentCount: number
	readonly dismissed?: readonly PullRequestBranch[]
}

const NOT_CONNECTED_ADMIN: GetGitHubStatusOutput = { status: 'not_connected', isAdmin: true }

// The two queries the bar reads are answered from the query cache both sides share, so nothing goes to the network.
function Seeded({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { queryClient: api } = useRiptideApi()
	const queryClient = useQueryClient()
	useState(() => {
		useSettingsStore.setState({ githubPrPanelEnabled: true })
		useOpenPullRequestBarStore.setState({
			dismissed: Object.fromEntries((variant.dismissed ?? []).map((branch) => [pullRequestBranchKey(branch), true])),
		})
		queryClient.setQueryData(
			api.integrations.github.getStatus.queryOptions({ input: {}, context: { silent: true } }).queryKey,
			variant.github,
		)
		queryClient.setQueryData(
			api.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
				input: { sessionId: SESSION_ID },
				context: { silent: true },
			}).queryKey,
			{ branches: variant.branches },
		)
		return null
	})
	return <div className="w-[720px] rounded border bg-background font-mono">{children}</div>
}

const withReact = (variant: Variant): Story => ({
	render: () => (
		<Seeded variant={variant}>
			<ReactWiredOpenPullRequestBar
				target={{ kind: 'session', sessionId: SESSION_ID }}
				taskId={TASK_ID}
				openCommentCount={variant.openCommentCount}
			/>
		</Seeded>
	),
})

const withPort = (variant: Variant): Story => ({
	render: () => (
		<Seeded variant={variant}>
			<Island
				component={WiredOpenPullRequestBarPort}
				props={{
					target: { kind: 'session', sessionId: SESSION_ID },
					taskId: TASK_ID,
					openCommentCount: variant.openCommentCount,
				}}
			/>
		</Seeded>
	),
})

const CONNECT: Variant = { github: NOT_CONNECTED_ADMIN, branches: [APP], openCommentCount: 0 }
const CONNECT_DEMOTED: Variant = { github: NOT_CONNECTED_ADMIN, branches: [APP], openCommentCount: 3 }
const CONNECT_TWO: Variant = { github: NOT_CONNECTED_ADMIN, branches: [APP, DOCS], openCommentCount: 0 }
const MEMBER: Variant = { github: { status: 'not_connected', isAdmin: false }, branches: [APP], openCommentCount: 0 }
const DISABLED: Variant = { github: { status: 'disabled', isAdmin: true }, branches: [APP], openCommentCount: 0 }
const DISMISSED: Variant = { ...CONNECT, dismissed: [APP] }
const NO_BRANCHES: Variant = { github: NOT_CONNECTED_ADMIN, branches: [], openCommentCount: 0 }

export const ReactConnect = withReact(CONNECT)
export const PortConnect = withPort(CONNECT)
export const ReactConnectDemoted = withReact(CONNECT_DEMOTED)
export const PortConnectDemoted = withPort(CONNECT_DEMOTED)
export const ReactConnectTwoBranches = withReact(CONNECT_TWO)
export const PortConnectTwoBranches = withPort(CONNECT_TWO)
export const ReactMember = withReact(MEMBER)
export const PortMember = withPort(MEMBER)
export const ReactDisabled = withReact(DISABLED)
export const PortDisabled = withPort(DISABLED)
export const ReactDismissed = withReact(DISMISSED)
export const PortDismissed = withPort(DISMISSED)
export const ReactNoBranches = withReact(NO_BRANCHES)
export const PortNoBranches = withPort(NO_BRANCHES)
