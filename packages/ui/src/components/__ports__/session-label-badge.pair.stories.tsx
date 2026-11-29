import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { RPI_LABELS, SessionLabelBadge } from '../session-label-badge'
import { SessionLabelBadgePairDemo } from './session-label-badge.pair.ui'

const meta = { title: 'Ports/SessionLabelBadge', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const labels = [...RPI_LABELS, { name: 'custom', title: 'custom label' }]

export const ReactAllLabels: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2 p-8">
      {labels.map((label) => (
        <SessionLabelBadge key={label.name} label={label} />
      ))}
    </div>
  ),
}

export const PortAllLabels: Story = {
  render: () => <Island component={SessionLabelBadgePairDemo} props={{ labels }} />,
}
