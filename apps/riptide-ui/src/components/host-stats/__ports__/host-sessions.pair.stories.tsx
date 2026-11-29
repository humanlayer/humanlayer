import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { HostActiveSessions } from '../HostActiveSessions'
import { HostActiveSessionsDemo } from './host-sessions.pair.ui'

const sessions = [
	{ id: 'session-one', title: 'Fix the flaky sync test' },
	{ id: 'session-two', title: 'A very long session title that needs to be truncated by the link so the list stays on one line' },
]

const meta = {
	title: 'Ports/HostActiveSessions',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-72">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactNone: Story = { render: () => <HostActiveSessions sessionCount={0} sessions={sessions} /> }
export const PortNone: Story = {
	render: () => <Island component={HostActiveSessionsDemo} props={{ variant: 'none' }} />,
}

export const ReactUnreported: Story = { render: () => <HostActiveSessions sessionCount={3} sessions={undefined} /> }
export const PortUnreported: Story = {
	render: () => <Island component={HostActiveSessionsDemo} props={{ variant: 'unreported' }} />,
}

export const ReactListed: Story = { render: () => <HostActiveSessions sessionCount={2} sessions={sessions} /> }
export const PortListed: Story = {
	render: () => <Island component={HostActiveSessionsDemo} props={{ variant: 'listed' }} />,
}

export const ReactPartlyListed: Story = { render: () => <HostActiveSessions sessionCount={5} sessions={sessions} /> }
export const PortPartlyListed: Story = {
	render: () => <Island component={HostActiveSessionsDemo} props={{ variant: 'partly-listed' }} />,
}
