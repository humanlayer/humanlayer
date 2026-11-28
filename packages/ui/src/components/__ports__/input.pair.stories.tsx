import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Input } from '../input'
import { InputPairDemo } from './input.pair.ui'

const meta = { title: 'Ports/Input', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-3 p-4">
      <Input placeholder="Placeholder" />
      <Input type="text" defaultValue="With value" />
      <Input type="password" placeholder="Password" />
      <Input disabled placeholder="Disabled" />
      <Input aria-invalid="true" placeholder="Invalid" />
      <Input type="file" />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={InputPairDemo} props={{}} /> }
