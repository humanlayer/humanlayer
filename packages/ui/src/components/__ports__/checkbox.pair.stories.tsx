import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { Checkbox } from '../checkbox'
import { CheckboxPairDemo } from './checkbox.pair.ui'

const meta = { title: 'Ports/Checkbox', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(true)
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <Checkbox id="pair-checkbox-first" checked={first} onCheckedChange={(checked) => setFirst(checked === true)} />
        <label htmlFor="pair-checkbox-first">Accept terms</label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="pair-checkbox-second"
          checked={second}
          onCheckedChange={(checked) => setSecond(checked === true)}
        />
        <label htmlFor="pair-checkbox-second">Remember me</label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox checked="indeterminate" aria-label="Mixed" />
        <Checkbox checked={false} disabled aria-label="Disabled off" />
        <Checkbox checked disabled aria-label="Disabled on" />
      </div>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={CheckboxPairDemo} props={{}} /> }
