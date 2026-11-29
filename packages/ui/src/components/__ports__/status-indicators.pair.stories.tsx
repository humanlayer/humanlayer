import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { renderSessionStatusIndicator, renderTaskStatusIndicator, UnreadBullet } from '../sidebar/status-indicators'
import { sessionStatuses, StatusIndicatorsDemo, taskStatuses } from './status-indicators.pair.ui'

const meta = { title: 'Ports/StatusIndicators', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactIndicators: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <UnreadBullet />
        {taskStatuses.map((status) => (
          <span key={`task-${status}`}>{renderTaskStatusIndicator(status)}</span>
        ))}
      </div>
      <div className="flex items-center gap-3">
        {sessionStatuses.map((status) => (
          <span key={`session-${status}`}>{renderSessionStatusIndicator(status)}</span>
        ))}
      </div>
    </div>
  ),
}
export const PortIndicators: Story = { render: () => <Island component={StatusIndicatorsDemo} props={{}} /> }
