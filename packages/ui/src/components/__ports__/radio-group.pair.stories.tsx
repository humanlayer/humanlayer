import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { RadioGroup, RadioGroupItem } from '../radio-group'
import { RadioGroupPairDemo } from './radio-group.pair.ui'

const meta = { title: 'Ports/RadioGroup', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  const [mode, setMode] = useState('auto')
  return (
    <div className="p-4">
      <RadioGroup value={mode} onValueChange={setMode}>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="auto" id="pair-radio-auto" />
          <label htmlFor="pair-radio-auto">auto</label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="electric" id="pair-radio-electric" />
          <label htmlFor="pair-radio-electric">electric</label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="query" id="pair-radio-query" disabled />
          <label htmlFor="pair-radio-query">query</label>
        </div>
      </RadioGroup>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={RadioGroupPairDemo} props={{}} /> }
