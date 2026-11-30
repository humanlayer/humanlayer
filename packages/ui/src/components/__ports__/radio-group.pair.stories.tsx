import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { RadioGroup, RadioGroupItem } from '../radio-group'
import { RadioGroupAfterButtonDemo, RadioGroupPairDemo } from './radio-group.pair.ui'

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

function ReactAfterButtonDemo() {
  const [mode, setMode] = useState('electric')
  return (
    <div className="p-4">
      <button type="button" role="checkbox" aria-checked="false">
        Before
      </button>
      <RadioGroup value={mode} onValueChange={setMode}>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="auto" id="pair-radio-after-auto" />
          <label htmlFor="pair-radio-after-auto">auto</label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="electric" id="pair-radio-after-electric" />
          <label htmlFor="pair-radio-after-electric">electric</label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="query" id="pair-radio-after-query" disabled />
          <label htmlFor="pair-radio-after-query">query</label>
        </div>
      </RadioGroup>
    </div>
  )
}

// The first control is a button: Tab from it lands on the checked radio through the group's own tab stop.
export const ReactAfterButton: Story = { render: () => <ReactAfterButtonDemo /> }
export const PortAfterButton: Story = { render: () => <Island component={RadioGroupAfterButtonDemo} props={{}} /> }
