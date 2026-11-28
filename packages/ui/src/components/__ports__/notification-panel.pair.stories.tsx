import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { NotificationEmptyState, NotificationPanel } from '../notifications/NotificationPanel'
import { NotificationPanelDemo } from './notification-panel.pair.ui'

const meta = {
  title: 'Ports/NotificationPanel',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactRows: Story = {
  render: () => (
    <div className="w-96 border border-border">
      <NotificationPanel count={2} activeRowId="row-1">
        <div id="row-1" role="option" className="px-3 py-1 text-xs">First</div>
        <div id="row-2" role="option" className="px-3 py-1 text-xs">Second</div>
      </NotificationPanel>
    </div>
  ),
}

export const PortRows: Story = {
  render: () => <Island component={NotificationPanelDemo} props={{}} />,
}

export const ReactEmpty: Story = {
  render: () => (
    <div className="w-96 border border-border">
      <NotificationPanel count={0} activeRowId={undefined}>
        <NotificationEmptyState />
      </NotificationPanel>
    </div>
  ),
}

export const PortEmpty: Story = {
  render: () => <Island component={NotificationPanelDemo} props={{ empty: true }} />,
}
