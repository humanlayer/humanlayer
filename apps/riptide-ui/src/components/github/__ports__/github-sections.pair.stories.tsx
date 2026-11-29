import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { EarlierPullRequests } from '../EarlierPullRequests'
import { GitHubRepoSection } from '../GitHubRepoSection'
import { PullRequestStatusBlock } from '../PullRequestStatusBlock'
import { earlierPullRequests, GitHubSectionsDemo, pullRequest, pullRequestOf, STALE_SINCE } from './github-sections.pair.ui'

const panel = <p className="px-1 text-xs">Pull request panel</p>

const meta = {
	title: 'Ports/GitHubSections',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[352px] border border-border/60 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactRepoOpen: Story = {
	render: () => (
		<GitHubRepoSection
			name="humanlayer/syncopate"
			branch="feat/metrics-cost"
			failingCheckCount={1}
			pullRequest={pullRequest}
		>
			{panel}
		</GitHubRepoSection>
	),
}
export const PortRepoOpen: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'repo-open' }} />,
}

export const ReactRepoShut: Story = {
	render: () => (
		<GitHubRepoSection
			name="humanlayer/syncopate"
			branch="feat/metrics-cost"
			failingCheckCount={1}
			pullRequest={pullRequest}
			defaultOpen={false}
		>
			{panel}
		</GitHubRepoSection>
	),
}
export const PortRepoShut: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'repo-shut' }} />,
}

export const ReactRepoCurrent: Story = {
	render: () => (
		<GitHubRepoSection
			name="humanlayer/syncopate"
			branch="feat/metrics-cost"
			isCurrent
			failingCheckCount={0}
			pullRequest={pullRequest}
		>
			{panel}
		</GitHubRepoSection>
	),
}
export const PortRepoCurrent: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'repo-current' }} />,
}

export const ReactRepoTwo: Story = {
	render: () => (
		<div className="flex flex-col gap-2">
			<GitHubRepoSection
				name="humanlayer/syncopate"
				branch="feat/metrics-cost"
				isCurrent
				failingCheckCount={1}
				pullRequest={pullRequest}
			>
				{panel}
			</GitHubRepoSection>
			<GitHubRepoSection
				name="humanlayer/agentlayer"
				branch="feat/metrics-cost"
				failingCheckCount={0}
				pullRequest={{ state: 'open', isDraft: true }}
				defaultOpen={false}
			>
				{panel}
			</GitHubRepoSection>
		</div>
	),
}
export const PortRepoTwo: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'repo-two' }} />,
}

export const ReactRepoControlled: Story = {
	render: () => (
		<GitHubRepoSection
			name="humanlayer/syncopate"
			branch="feat/metrics-cost"
			failingCheckCount={2}
			pullRequest={{ state: 'merged', isDraft: false }}
			open={false}
		>
			{panel}
		</GitHubRepoSection>
	),
}
export const PortRepoControlled: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'repo-controlled' }} />,
}

export const ReactEarlier: Story = {
	render: () => <EarlierPullRequests pullRequests={earlierPullRequests} />,
}
export const PortEarlier: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'earlier' }} />,
}

export const ReactStatusReady: Story = {
	render: () => <PullRequestStatusBlock pullRequest={pullRequest} branch={pullRequest.headRef} />,
}
export const PortStatusReady: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-ready' }} />,
}

export const ReactStatusDraft: Story = {
	render: () => (
		<PullRequestStatusBlock
			pullRequest={pullRequestOf({ isDraft: true, reviewDecision: null })}
			branch={pullRequest.headRef}
		/>
	),
}
export const PortStatusDraft: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-draft' }} />,
}

export const ReactStatusConflicting: Story = {
	render: () => (
		<PullRequestStatusBlock pullRequest={pullRequestOf({ mergeable: false })} branch={pullRequest.headRef} />
	),
}
export const PortStatusConflicting: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-conflicting' }} />,
}

export const ReactStatusUnknownMergeability: Story = {
	render: () => (
		<PullRequestStatusBlock
			pullRequest={pullRequestOf({ mergeable: null, reviewDecision: 'APPROVED' })}
			branch={pullRequest.headRef}
		/>
	),
}
export const PortStatusUnknownMergeability: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-unknown-mergeability' }} />,
}

export const ReactStatusMerged: Story = {
	render: () => (
		<PullRequestStatusBlock
			pullRequest={pullRequestOf({ state: 'merged', reviewDecision: 'APPROVED' })}
			branch={pullRequest.headRef}
		/>
	),
}
export const PortStatusMerged: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-merged' }} />,
}

export const ReactStatusNone: Story = {
	render: () => <PullRequestStatusBlock pullRequest={null} branch="feat/metrics-cost" />,
}
export const PortStatusNone: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-none' }} />,
}

export const ReactStatusNoneBranchless: Story = {
	render: () => <PullRequestStatusBlock pullRequest={null} branch={null} />,
}
export const PortStatusNoneBranchless: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-none-branchless' }} />,
}

export const ReactStatusStale: Story = {
	render: () => (
		<PullRequestStatusBlock pullRequest={pullRequest} branch={pullRequest.headRef} staleSince={STALE_SINCE} />
	),
}
export const PortStatusStale: Story = {
	render: () => <Island component={GitHubSectionsDemo} props={{ variant: 'status-stale' }} />,
}
