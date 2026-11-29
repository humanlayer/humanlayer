import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { StatusBadge } from '../conversation-stream/status-badge'
import { StatusBadgeDemo } from './status-badge.pair.ui'

const meta = { title: 'Ports/StatusBadge', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="flex items-center gap-2 p-4">{children}</div>
)

export const ReactPending: Story = { render: () => <Frame><StatusBadge status="pending" /></Frame> }
export const PortPending: Story = { render: () => <Island component={StatusBadgeDemo} props={{ status: 'pending' }} /> }
export const ReactGroupRunning: Story = { render: () => <Frame><StatusBadge status="groupRunning" /></Frame> }
export const PortGroupRunning: Story = {
  render: () => <Island component={StatusBadgeDemo} props={{ status: 'groupRunning' }} />,
}
export const ReactInterrupted: Story = { render: () => <Frame><StatusBadge status="interrupted" /></Frame> }
export const PortInterrupted: Story = {
  render: () => <Island component={StatusBadgeDemo} props={{ status: 'interrupted' }} />,
}
export const ReactApproved: Story = { render: () => <Frame><StatusBadge status="approved" /></Frame> }
export const PortApproved: Story = { render: () => <Island component={StatusBadgeDemo} props={{ status: 'approved' }} /> }
