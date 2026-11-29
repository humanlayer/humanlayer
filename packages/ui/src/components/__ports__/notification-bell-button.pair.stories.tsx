import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { NotificationBellButton } from '../notifications/NotificationBellButton'
import { NotificationBellButtonDemo } from './notification-bell-button.pair.ui'

const meta = { title: 'Ports/NotificationBellButton', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const react = (count: number, ringCount: number) => (
  <div className="p-4">
    <NotificationBellButton count={count} ringCount={ringCount} />
  </div>
)
const port = (count: number, ringCount: number) => (
  <div className="p-4">
    <Island component={NotificationBellButtonDemo} props={{ count, ringCount }} />
  </div>
)

export const ReactEmpty: Story = { render: () => react(0, 0) }
export const PortEmpty: Story = { render: () => port(0, 0) }
export const ReactOne: Story = { render: () => react(1, 0) }
export const PortOne: Story = { render: () => port(1, 0) }
export const ReactMany: Story = { render: () => react(7, 0) }
export const PortMany: Story = { render: () => port(7, 0) }
export const ReactOverflow: Story = { render: () => react(120, 0) }
export const PortOverflow: Story = { render: () => port(120, 0) }
