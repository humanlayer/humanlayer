import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'

import { GitHubConnectSkeleton } from '../GitHubConnectSkeleton'
import { SidebarWidgetGitHub } from '../SidebarWidgetGitHub'
import { checks, GitHubWiredDemo, reviewedPullRequest } from './github-wired.pair.ui'

const meta = {
	title: 'Ports/GitHubWired',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="flex h-[560px] w-[352px] flex-col gap-2 border border-border/60 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const skeleton = { repoFullName: 'humanlayer/syncopate', branch: 'fix-flaky-retry', onConnect: fn() }
const branch = 'feat/metrics-cost'

export const ReactConnectAdmin: Story = {
	render: () => <GitHubConnectSkeleton {...skeleton} isAdmin orgName="humanlayer" />,
}
export const PortConnectAdmin: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'connect-admin' }} />,
}

export const ReactConnectAdminNoOrg: Story = {
	render: () => <GitHubConnectSkeleton {...skeleton} isAdmin orgName={null} />,
}
export const PortConnectAdminNoOrg: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'connect-admin-no-org' }} />,
}

export const ReactConnectMember: Story = {
	render: () => <GitHubConnectSkeleton {...skeleton} isAdmin={false} orgName="humanlayer" />,
}
export const PortConnectMember: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'connect-member' }} />,
}

export const ReactSidebarLive: Story = {
	render: () => (
		<SidebarWidgetGitHub pullRequest={reviewedPullRequest} branch={reviewedPullRequest.headRef} checks={checks} />
	),
}
export const PortSidebarLive: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-live' }} />,
}

export const ReactSidebarNoPr: Story = {
	render: () => <SidebarWidgetGitHub pullRequest={null} branch={branch} checks={[]} />,
}
export const PortSidebarNoPr: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-no-pr' }} />,
}

export const ReactSidebarNoChecks: Story = {
	render: () => <SidebarWidgetGitHub pullRequest={reviewedPullRequest} branch={reviewedPullRequest.headRef} checks={[]} />,
}
export const PortSidebarNoChecks: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-no-checks' }} />,
}

export const ReactSidebarUnavailable: Story = {
	render: () => <SidebarWidgetGitHub pullRequest={null} branch={branch} checks={[]} state="unavailable" />,
}
export const PortSidebarUnavailable: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-unavailable' }} />,
}

export const ReactSidebarRecorded: Story = {
	render: () => (
		<SidebarWidgetGitHub
			pullRequest={reviewedPullRequest}
			branch={reviewedPullRequest.headRef}
			checks={[]}
			state="recorded"
		/>
	),
}
export const PortSidebarRecorded: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-recorded' }} />,
}

export const ReactSidebarLoading: Story = {
	render: () => <SidebarWidgetGitHub pullRequest={null} branch={branch} checks={[]} hasPullRequest state="loading" />,
}
export const PortSidebarLoading: Story = {
	render: () => <Island component={GitHubWiredDemo} props={{ variant: 'sidebar-loading' }} />,
}
