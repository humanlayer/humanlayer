import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { NotificationRow } from '../notifications/NotificationRow'
import { NotificationRowPairDemo, PAIR_NOTIFICATIONS } from './notification-row.pair.ui'

const meta = { title: 'Ports/NotificationRow', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const none = () => undefined

export const ReactRows: Story = {
  render: () => (
    <div className="w-96 border border-border bg-background" role="listbox">
      {PAIR_NOTIFICATIONS.map((row) => (
        <NotificationRow key={row.id} {...row} onSelect={none} onHover={none} />
      ))}
    </div>
  ),
}
export const PortRows: Story = {
  render: () => <Island component={NotificationRowPairDemo} props={{ rows: PAIR_NOTIFICATIONS }} />,
}
