import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { WiredGitHubRepoSection } from '../WiredGitHubRepoSection'
import { pullRequestOf } from './github-sections.pair.ui'
import { ReactWiredGitHubRepoSection } from './ReactWiredGitHubRepoSection.reference'

// A section that starts shut draws the recorded pull request and opens no stream, so it needs no API or sync.
const meta = {
	title: 'Ports/WiredGitHubRepoSection',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="flex w-[352px] flex-col gap-2 border border-border/60 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const scope: PullRequestScope = { sessionId: '0198c5f0-0000-7000-8000-000000000001' }

const branchOf = (changes: Partial<PullRequestBranch>): PullRequestBranch => ({
	repoFullName: 'humanlayer/syncopate',
	branch: 'feat/metrics-cost',
	isCurrent: false,
	installed: true,
	sessionIds: [],
	pullRequest: null,
	...changes,
})

const reactStory = (branch: PullRequestBranch): Story => ({
	render: () => (
		<ReactWiredGitHubRepoSection
			scope={scope}
			branch={branch}
			hideRepoHeader={false}
			preferOpen={false}
			deliverySessionId={null}
		/>
	),
})
const portStory = (branch: PullRequestBranch): Story => ({
	render: () => (
		<WiredGitHubRepoSection
			scope={scope}
			branch={branch}
			hideRepoHeader={false}
			preferOpen={false}
			deliverySessionId={null}
		/>
	),
})

const recorded = branchOf({ pullRequest: pullRequestOf() })
const current = branchOf({ isCurrent: true, pullRequest: pullRequestOf({ isDraft: true, reviewDecision: null }) })
const merged = branchOf({ pullRequest: pullRequestOf({ state: 'merged' }) })
const none = branchOf({})

export const ReactRecorded = reactStory(recorded)
export const PortRecorded = portStory(recorded)
export const ReactRecordedCurrent = reactStory(current)
export const PortRecordedCurrent = portStory(current)
export const ReactRecordedMerged = reactStory(merged)
export const PortRecordedMerged = portStory(merged)
export const ReactRecordedNone = reactStory(none)
export const PortRecordedNone = portStory(none)
