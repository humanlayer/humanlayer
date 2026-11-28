import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { Switch } from '../switch'
import { SwitchPairDemo } from './switch.pair.ui'

const meta = { title: 'Ports/Switch', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(true)
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <Switch id="pair-switch-first" checked={first} onCheckedChange={setFirst} />
        <label htmlFor="pair-switch-first">Notifications</label>
      </div>
      <div className="flex items-center gap-2">
        <Switch id="pair-switch-second" checked={second} onCheckedChange={setSecond} />
        <label htmlFor="pair-switch-second">Auto update</label>
      </div>
      <div className="flex items-center gap-2">
        <Switch checked={false} disabled aria-label="Disabled off" />
        <Switch checked disabled aria-label="Disabled on" />
      </div>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={SwitchPairDemo} props={{}} /> }
