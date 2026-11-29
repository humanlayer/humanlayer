import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'

import { ProviderSignInCard, type ProviderSignInRequest } from '../ProviderSignInCard'
import { ProviderSignInTerminalFallback } from '../ProviderSignInTerminalFallback'
import { ProviderSignInCardPairDemo, ProviderSignInCardPairVariant } from './provider-sign-in-card.pair.ui'

const meta = {
	title: 'Ports/ProviderSignInCard',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-full max-w-xl bg-background p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const claudeUrl = 'https://claude.ai/oauth/authorize?code=true'

const request = (overrides: Partial<ProviderSignInRequest>): ProviderSignInRequest => ({
	id: 'req-1',
	status: 'requested',
	url: null,
	userCode: null,
	submittedCode: null,
	error: null,
	accountLabel: null,
	...overrides,
})

const ReactCard = (props: Partial<React.ComponentProps<typeof ProviderSignInCard>>) => (
	<ProviderSignInCard
		provider="claude"
		variant="card"
		host={{ state: 'ready' }}
		isStarting={false}
		request={null}
		onSignIn={fn()}
		onCancel={fn()}
		onSubmitCode={fn()}
		onOpenUrl={fn()}
		onOpenDaemonSettings={fn()}
		{...props}
	/>
)

const portOf = (variant: typeof ProviderSignInCardPairVariant.Type): Story => ({
	render: () => <Island component={ProviderSignInCardPairDemo} props={{ variant }} />,
})

export const ReactNotSignedIn: Story = { render: () => <ReactCard /> }
export const PortNotSignedIn: Story = portOf('not-signed-in')

export const ReactNoHost: Story = { render: () => <ReactCard host={{ state: 'offline' }} /> }
export const PortNoHost: Story = portOf('no-host')

export const ReactOutdatedHost: Story = {
	render: () => <ReactCard host={{ state: 'outdated', daemonVersion: '0.31.173-dev.0' }} />,
}
export const PortOutdatedHost: Story = portOf('outdated-host')

export const ReactStarting: Story = { render: () => <ReactCard request={request({ status: 'requested' })} /> }
export const PortStarting: Story = portOf('starting')

export const ReactAwaitingCode: Story = {
	render: () => <ReactCard request={request({ status: 'awaiting_approval', url: claudeUrl })} />,
}
export const PortAwaitingCode: Story = portOf('awaiting-code')

export const ReactCheckingCode: Story = {
	render: () => (
		<ReactCard request={request({ status: 'awaiting_approval', url: claudeUrl, submittedCode: 'abc123' })} />
	),
}
export const PortCheckingCode: Story = portOf('checking-code')

export const ReactWrongCode: Story = {
	render: () => (
		<ReactCard
			request={request({
				status: 'awaiting_approval',
				url: claudeUrl,
				error: 'Could not sign in to Claude. The code was incomplete. Copy the full code and try again.',
			})}
		/>
	),
}
export const PortWrongCode: Story = portOf('wrong-code')

export const ReactDeviceCode: Story = {
	render: () => (
		<ReactCard
			provider="codex"
			request={request({
				status: 'awaiting_approval',
				url: 'https://auth.openai.com/codex/device',
				userCode: 'K7PQ-M3XZ',
			})}
		/>
	),
}
export const PortDeviceCode: Story = portOf('device-code')

export const ReactSignedIn: Story = {
	render: () => (
		<ReactCard
			request={request({ status: 'succeeded', accountLabel: 'Signed in as dev@example.com · max plan' })}
		/>
	),
}
export const PortSignedIn: Story = portOf('signed-in')

export const ReactFailed: Story = {
	render: () => (
		<ReactCard request={request({ status: 'failed', error: 'Sign-in timed out. Start again when you are ready.' })} />
	),
}
export const PortFailed: Story = portOf('failed')

export const ReactInline: Story = {
	render: () => (
		<ReactCard variant="inline" request={request({ status: 'awaiting_approval', url: claudeUrl })} />
	),
}
export const PortInline: Story = portOf('inline')

export const ReactTerminalFallback: Story = {
	render: () => (
		<ReactCard>
			<ProviderSignInTerminalFallback provider="claude" />
		</ReactCard>
	),
}
export const PortTerminalFallback: Story = portOf('terminal-fallback')
