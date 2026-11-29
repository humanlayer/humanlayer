import { GitHubPushCard } from '@humanlayer/ui/components/conversation-stream'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'
import { fn } from 'storybook/test'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useRiptideApi } from '@/orpc/client'

import { OpenPullRequestRow } from '../OpenPullRequestRow'
import { WiredGitHubPushCard } from '../WiredGitHubPushCard.ui'
import { WiredOpenPullRequestRow } from '../WiredOpenPullRequestRow.ui'

const meta = {
	title: 'Ports/GitHubWiredRows',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] max-w-full border border-border/60 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The card is part of the GitHub panel experiment.
useSettingsStore.setState({ githubPrPanelEnabled: true })

// The two queries the card reads, answered at once: the status of GitHub and the branches of the session.
function stagedApi(input: { status: 'connected' | 'not_connected'; isAdmin: boolean }) {
	const key = `${input.status}-${input.isAdmin}`
	return {
		queryClient: {
			integrations: {
				github: {
					getStatus: {
						queryOptions: () => ({
							queryKey: ['story-github-status', key],
							queryFn: async () => ({ status: input.status, isAdmin: input.isAdmin }),
						}),
					},
					pullRequests: {
						listPullRequestBranches: {
							queryOptions: () => ({
								queryKey: ['story-github-branches', key],
								queryFn: async () => ({
									branches: [
										{
											branch: 'feat/metrics-cost',
											repoFullName: 'humanlayer/syncopate',
											isCurrent: true,
											installed: true,
											pullRequest: { number: 2261, isDraft: false },
										},
									],
								}),
							}),
						},
					},
				},
			},
		},
	}
}

function PortPushCard({ status, isAdmin }: { status: 'connected' | 'not_connected'; isAdmin: boolean }) {
	// The preview's publisher stages the real API again whenever it changes: this renders after it, for the same change, and stages the story's.
	useRiptideApi()
	useAuth()
	// SAFETY: a story: the port reads only the two github queries of the API.
	stageBridge(ApiBridge, stagedApi({ status, isAdmin }) as never)
	return (
		<Island
			component={WiredGitHubPushCard}
			props={{
				sessionId: `story-session-${status}-${isAdmin}`,
				toolCallId: `story-tool-${status}-${isAdmin}`,
				artifactPanel: { handleSidebarTabChange: noop, expandSidebar: noop },
				taskDiffReview: null,
			}}
			islandKey={`story-push-card-${status}-${isAdmin}`}
		/>
	)
}

export const ReactPushCardPullRequest: Story = {
	render: () => (
		<GitHubPushCard
			state={{ kind: 'pull_request', branch: 'feat/metrics-cost', number: 2261, isDraft: false, checkCount: null }}
			onConnect={fn()}
			onLater={fn()}
			onOpenGitHubTab={fn()}
		/>
	),
}
export const PortPushCardPullRequest: Story = {
	render: () => <PortPushCard status="connected" isAdmin />,
}

export const ReactPushCardNotConnected: Story = {
	render: () => (
		<GitHubPushCard
			state={{ kind: 'not_connected', branch: 'feat/metrics-cost', repoFullName: 'humanlayer/syncopate' }}
			onConnect={fn()}
			onLater={fn()}
			onOpenGitHubTab={fn()}
		/>
	),
}
export const PortPushCardNotConnected: Story = {
	render: () => <PortPushCard status="not_connected" isAdmin />,
}

// A task page has no session to send to, so the row offers to copy the prompt.
export const ReactOpenRowCopy: Story = {
	render: () => <OpenPullRequestRow kind="copy" pending={false} sent={false} error={null} onOpen={noop} />,
}
export const PortOpenRowCopy: Story = {
	render: () => <Island component={WiredOpenPullRequestRow} props={{ sessionId: null }} />,
}
