import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { DaemonTooOldNotice } from '../DaemonTooOldNotice'
import { FailingCheckCountBadge } from '../FailingCheckCountBadge'
import { GitHubConnectPrompt } from '../GitHubConnectPrompt'
import { GitHubOtherBranchesDivider } from '../GitHubOtherBranchesDivider'
import { GitHubPermissionPrompt } from '../GitHubPermissionPrompt'
import { GitHubRepositoriesWithoutAppNote } from '../GitHubRepositoriesWithoutAppNote'
import { GitHubNoticesDemo } from './github-notices.pair.ui'

const SETTINGS_URL = 'https://example.com/settings'
const noop = () => {}
const preventDefault = (event: { preventDefault: () => void }) => event.preventDefault()

const meta = {
	title: 'Ports/GitHubNotices',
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

export const ReactDaemonNamed: Story = {
	render: () => <DaemonTooOldNotice hostName="querytale" onOpenDaemonSettings={noop} />,
}
export const PortDaemonNamed: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'daemon-named' }} />,
}

export const ReactDaemonUnnamed: Story = {
	render: () => <DaemonTooOldNotice hostName={null} onOpenDaemonSettings={noop} />,
}
export const PortDaemonUnnamed: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'daemon-unnamed' }} />,
}

export const ReactConnectNotConnectedAdmin: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="not_connected"
			isAdmin
			settingsUrl={SETTINGS_URL}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectNotConnectedAdmin: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-not-connected-admin' }} />,
}

export const ReactConnectNotConnectedMember: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="not_connected"
			isAdmin={false}
			settingsUrl={SETTINGS_URL}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectNotConnectedMember: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-not-connected-member' }} />,
}

export const ReactConnectDisabledAdmin: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="disabled"
			isAdmin
			settingsUrl={SETTINGS_URL}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectDisabledAdmin: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-disabled-admin' }} />,
}

export const ReactConnectDisabledMember: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="disabled"
			isAdmin={false}
			settingsUrl={SETTINGS_URL}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectDisabledMember: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-disabled-member' }} />,
}

export const ReactConnectRepositoriesAdmin: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="repositories_without_app"
			isAdmin
			settingsUrl={SETTINGS_URL}
			repositories={['humanlayer/humanlayer']}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectRepositoriesAdmin: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-repositories-admin' }} />,
}

export const ReactConnectRepositoriesPluralMember: Story = {
	render: () => (
		<GitHubConnectPrompt
			reason="repositories_without_app"
			isAdmin={false}
			settingsUrl={SETTINGS_URL}
			repositories={['humanlayer/humanlayer', 'humanlayer/syncopate']}
			onOpenExternal={preventDefault}
			onAction={noop}
		/>
	),
}
export const PortConnectRepositoriesPluralMember: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'connect-repositories-plural-member' }} />,
}

export const ReactPermissionAdmin: Story = {
	render: () => <GitHubPermissionPrompt isAdmin settingsUrl={SETTINGS_URL} onOpenExternal={preventDefault} />,
}
export const PortPermissionAdmin: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'permission-admin' }} />,
}

export const ReactPermissionMember: Story = {
	render: () => (
		<GitHubPermissionPrompt isAdmin={false} settingsUrl={SETTINGS_URL} onOpenExternal={preventDefault} />
	),
}
export const PortPermissionMember: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'permission-member' }} />,
}

export const ReactWithoutAppAdmin: Story = {
	render: () => (
		<GitHubRepositoriesWithoutAppNote
			repositories={['humanlayer/humanlayer', 'humanlayer/syncopate']}
			isAdmin
			onOpenSettings={noop}
		/>
	),
}
export const PortWithoutAppAdmin: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'without-app-admin' }} />,
}

export const ReactWithoutAppMember: Story = {
	render: () => (
		<GitHubRepositoriesWithoutAppNote repositories={['humanlayer/humanlayer']} isAdmin={false} onOpenSettings={noop} />
	),
}
export const PortWithoutAppMember: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'without-app-member' }} />,
}

export const ReactFailingBadge: Story = {
	render: () => (
		<div className="flex items-center gap-2 text-xs">
			typecheck
			<FailingCheckCountBadge count={3} />
			<FailingCheckCountBadge count={0} />
		</div>
	),
}
export const PortFailingBadge: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'failing-badge' }} />,
}

export const ReactOtherBranches: Story = {
	render: () => <GitHubOtherBranchesDivider count={2} />,
}
export const PortOtherBranches: Story = {
	render: () => <Island component={GitHubNoticesDemo} props={{ variant: 'other-branches' }} />,
}
