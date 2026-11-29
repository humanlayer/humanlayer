import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SensitiveInput } from '../sensitive-input'
import { SensitiveTextarea } from '../sensitive-textarea'
import { SensitiveFieldsPairDemo } from './sensitive-fields.pair.ui'

const meta = { title: 'Ports/SensitiveFields', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-3 p-4">
      <SensitiveInput placeholder="API key" />
      <SensitiveInput type="password" className="font-bold" placeholder="Password" />
      <SensitiveInput disabled placeholder="Disabled" />
      <SensitiveTextarea placeholder="Prompt" />
      <SensitiveTextarea className="min-h-24" placeholder="Tall prompt" />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={SensitiveFieldsPairDemo} props={{}} /> }
