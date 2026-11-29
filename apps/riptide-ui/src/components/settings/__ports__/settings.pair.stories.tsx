import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'

import { HostDeleteDialog } from '../HostDeleteDialog'
import { KeybindingsSettingsSection } from '../KeybindingsSettingsSection'
import { LocalDaemonStopDialog } from '../LocalDaemonStopDialog'
import { MinimalistUiSetting } from '../MinimalistUiSetting'
import { MinimalistUiSetting as MinimalistUiSettingUi } from '../MinimalistUiSetting.ui'
import { PersonalAccessTokenRevokeDialog } from '../PersonalAccessTokenRevokeDialog'
import { TipsSettingsSection } from '../TipsSettingsSection'
import { CheckButton } from '../agent-sign-in/CheckButton'
import {
	SignInAgentRow,
	SignInHost,
	SignInHostHeader,
	SignInRowActions,
	SignInRowDetail,
	SignInRowStatus,
} from '../agent-sign-in/SignInHost'
import { ReactKeybindingsSettingsSection } from './ReactKeybindingsSettingsSection.reference'
import { ReactTipsSettingsSection } from './ReactTipsSettingsSection.reference'
import { SettingsDialogDemo, SettingsSignInDemo } from './settings.pair.ui'

const meta = { title: 'Ports/Settings', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

export const ReactKeybindings: Story = { render: () => <ReactKeybindingsSettingsSection /> }
// The adapter: the Island over the port.
export const PortKeybindings: Story = { render: () => <KeybindingsSettingsSection /> }

export const ReactTips: Story = { render: () => <ReactTipsSettingsSection /> }
export const PortTips: Story = { render: () => <TipsSettingsSection /> }

export const ReactMinimalist: Story = { render: () => <MinimalistUiSetting /> }
export const PortMinimalist: Story = { render: () => <Island component={MinimalistUiSettingUi} props={{}} /> }

export const ReactHostDelete: Story = {
	render: () => (
		<HostDeleteDialog open displayName="mac-mini" isPending={false} onOpenChange={noop} onConfirm={async () => {}} />
	),
}
export const PortHostDelete: Story = { render: () => <Island component={SettingsDialogDemo} props={{ which: 'host' }} /> }

export const ReactHostDeletePending: Story = {
	render: () => (
		<HostDeleteDialog open displayName="mac-mini" isPending onOpenChange={noop} onConfirm={async () => {}} />
	),
}
export const PortHostDeletePending: Story = {
	render: () => <Island component={SettingsDialogDemo} props={{ which: 'host', pending: true }} />,
}

export const ReactDaemonStop: Story = {
	render: () => <LocalDaemonStopDialog open onOpenChange={noop} onConfirm={async () => {}} />,
}
export const PortDaemonStop: Story = {
	render: () => <Island component={SettingsDialogDemo} props={{ which: 'daemon' }} />,
}

export const ReactTokenRevoke: Story = {
	render: () => (
		<PersonalAccessTokenRevokeDialog open tokenName="ci-token" isPending={false} onOpenChange={noop} onConfirm={noop} />
	),
}
export const PortTokenRevoke: Story = {
	render: () => <Island component={SettingsDialogDemo} props={{ which: 'token' }} />,
}

export const ReactTokenRevokePending: Story = {
	render: () => (
		<PersonalAccessTokenRevokeDialog open tokenName="ci-token" isPending onOpenChange={noop} onConfirm={noop} />
	),
}
export const PortTokenRevokePending: Story = {
	render: () => <Island component={SettingsDialogDemo} props={{ which: 'token', pending: true }} />,
}

const ReactSignIn = ({ online, checking }: { online: boolean; checking: boolean }) => (
	<div className="grid gap-px p-4">
		<SignInHost dimmed={!online}>
			<SignInHostHeader name="Mac mini" shortId="a1b2c3" online={online} isThisComputer={online}>
				<CheckButton isChecking={checking} primary onClick={noop}>
					Check all
				</CheckButton>
			</SignInHostHeader>
			<SignInAgentRow name="Claude Code">
				<SignInRowStatus label="Signed in" tone="ready">
					<span>Version 2.0.1</span>
				</SignInRowStatus>
				<SignInRowActions>
					<CheckButton isChecking={checking} onClick={noop}>
						Recheck
					</CheckButton>
				</SignInRowActions>
			</SignInAgentRow>
			<SignInAgentRow name="Codex">
				<SignInRowStatus label="Sign-in failed" tone="failed" />
				<SignInRowActions />
				<SignInRowDetail>
					<p>Run codex login on this host.</p>
				</SignInRowDetail>
			</SignInAgentRow>
			<SignInAgentRow name="Gemini">
				<SignInRowStatus label="Checking" tone="active" />
				<SignInRowActions />
				<SignInRowStatus label="Not checked" tone="idle" />
			</SignInAgentRow>
		</SignInHost>
	</div>
)

export const ReactSignInOnline: Story = { render: () => <ReactSignIn online checking={false} /> }
export const PortSignInOnline: Story = {
	render: () => <Island component={SettingsSignInDemo} props={{ online: true, checking: false }} />,
}
export const ReactSignInOfflineChecking: Story = { render: () => <ReactSignIn online={false} checking /> }
export const PortSignInOfflineChecking: Story = {
	render: () => <Island component={SettingsSignInDemo} props={{ online: false, checking: true }} />,
}
