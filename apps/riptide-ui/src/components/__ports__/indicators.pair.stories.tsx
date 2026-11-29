import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { MinimalistTryBanner } from '../MinimalistTryBanner.ui'
import { PendingApprovalIndicator } from '../PendingApprovalIndicator.ui'
import { ReactMinimalistTryBanner } from './ReactMinimalistTryBanner.reference'
import { ReactPendingApprovalIndicator } from './ReactPendingApprovalIndicator.reference'

const noop = () => {}

const meta = {
	title: 'Ports/Indicators',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="relative h-32 w-[480px] border border-border/60">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactPendingOne: Story = {
	render: () => (
		<ReactPendingApprovalIndicator pendingCount={1} needsApproval oldestInViewport={false} onClick={noop} />
	),
}
export const PortPendingOne: Story = {
	render: () => (
		<Island
			component={PendingApprovalIndicator}
			props={{ pendingCount: 1, needsApproval: true, oldestInViewport: false }}
		/>
	),
}

export const ReactPendingMany: Story = {
	render: () => (
		<ReactPendingApprovalIndicator pendingCount={3} needsApproval oldestInViewport={false} onClick={noop} />
	),
}
export const PortPendingMany: Story = {
	render: () => (
		<Island
			component={PendingApprovalIndicator}
			props={{ pendingCount: 3, needsApproval: true, oldestInViewport: false }}
		/>
	),
}

export const ReactPendingInView: Story = {
	render: () => <ReactPendingApprovalIndicator pendingCount={2} needsApproval oldestInViewport onClick={noop} />,
}
export const PortPendingInView: Story = {
	render: () => (
		<Island
			component={PendingApprovalIndicator}
			props={{ pendingCount: 2, needsApproval: true, oldestInViewport: true }}
		/>
	),
}

export const ReactTryBanner: Story = { render: () => <ReactMinimalistTryBanner /> }
export const PortTryBanner: Story = { render: () => <Island component={MinimalistTryBanner} props={{}} /> }
