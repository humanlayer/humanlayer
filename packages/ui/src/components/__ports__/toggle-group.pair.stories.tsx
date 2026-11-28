import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { ToggleGroup, ToggleGroupItem } from '../toggle-group'
import { ToggleGroupPairDemo } from './toggle-group.pair.ui'

const meta = { title: 'Ports/ToggleGroup', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  const [range, setRange] = useState('30')
  const [style, setStyle] = useState(['bold'])
  return (
    <div className="flex flex-col gap-4 p-4">
      <ToggleGroup
        type="single"
        value={range}
        onValueChange={setRange}
        variant="outline"
        size="sm"
        className="text-xs"
        aria-label="Range"
      >
        {['7', '30', '90'].map((value) => (
          <ToggleGroupItem key={value} value={value} aria-label={`${value} days`}>
            {value}d
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ToggleGroup type="multiple" value={style} onValueChange={setStyle} spacing={2}>
        <ToggleGroupItem value="bold">bold</ToggleGroupItem>
        <ToggleGroupItem value="italic">italic</ToggleGroupItem>
        <ToggleGroupItem value="underline" disabled>
          underline
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={ToggleGroupPairDemo} props={{}} /> }
