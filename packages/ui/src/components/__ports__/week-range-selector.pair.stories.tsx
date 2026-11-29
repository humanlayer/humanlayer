import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { Island } from '../../effect-ui/Island'
import { WeekRangeSelector, type WeekRange } from '../charts/week-range-selector'
import { WeekRangeSelectorPair } from './week-range-selector.pair.ui'

const meta = { title: 'Ports/WeekRangeSelector', parameters: { layout: 'centered' } } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const Stateful = (props: { available?: readonly WeekRange[]; describedBy?: string }) => {
  const [value, setValue] = useState<WeekRange>(8)
  return (
    <div>
      <WeekRangeSelector value={value} onChange={setValue} {...props} />
      <p id="why">Only the last 8 weeks have data</p>
    </div>
  )
}

const port = (props: { available?: readonly WeekRange[]; describedBy?: string }): Story => ({
  render: () => (
    <div>
      <Island component={WeekRangeSelectorPair} props={{ value: 8, ...props }} />
      <p id="why">Only the last 8 weeks have data</p>
    </div>
  ),
})

export const ReactAll: Story = { render: () => <Stateful /> }
export const PortAll = port({})
export const ReactLimited: Story = { render: () => <Stateful available={[4, 8]} describedBy="why" /> }
export const PortLimited = port({ available: [4, 8], describedBy: 'why' })
