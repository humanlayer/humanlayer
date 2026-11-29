import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { MobileSessionDetailPage } from '../MobileSessionDetailPage'
import { MESSAGE_EVENTS, PENDING_EVENTS, QUEUED, TOOL_RESULTS, type SessionDetailCaseName } from './session-detail.pair.config'
import { MobileSessionDetailPagePairDemo } from './session-detail.pair.ui'

const meta = {
	title: 'Ports/MobileSessionDetailPage',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function ReactSessionDetail({ name }: { name: SessionDetailCaseName }) {
	const events = { empty: [], messages: MESSAGE_EVENTS, pending: PENDING_EVENTS, queued: MESSAGE_EVENTS }[name]
	return (
		<MobileSessionDetailPage
			sessionId="session-1"
			sessionTitle="Fix authentication bug"
			sessionHostName={name === 'messages' ? 'dex-macbook' : undefined}
			workingDir={name === 'messages' ? '/Users/dex/workspaces/syncopate' : undefined}
			onBack={noop}
			events={events}
			toolResultsByKey={TOOL_RESULTS}
			onApprove={noop}
			onDeny={noop}
			onApproveWithSuggestions={noop}
			onCancelDeny={noop}
			queuedMessages={name === 'queued' ? QUEUED : undefined}
			onQueuedSendNow={noop}
			onQueuedRemove={noop}
			composer={<div className="shrink-0 border-t border-border px-4 py-3 text-xs">Composer</div>}
		/>
	)
}

export const ReactEmpty: Story = { render: () => <ReactSessionDetail name="empty" /> }
export const PortEmpty: Story = {
	render: () => <Island component={MobileSessionDetailPagePairDemo} props={{ name: 'empty' }} />,
}
export const ReactMessages: Story = { render: () => <ReactSessionDetail name="messages" /> }
export const PortMessages: Story = {
	render: () => <Island component={MobileSessionDetailPagePairDemo} props={{ name: 'messages' }} />,
}
export const ReactPending: Story = { render: () => <ReactSessionDetail name="pending" /> }
export const PortPending: Story = {
	render: () => <Island component={MobileSessionDetailPagePairDemo} props={{ name: 'pending' }} />,
}
export const ReactQueued: Story = { render: () => <ReactSessionDetail name="queued" /> }
export const PortQueued: Story = {
	render: () => <Island component={MobileSessionDetailPagePairDemo} props={{ name: 'queued' }} />,
}
