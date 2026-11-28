import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Label } from '../label'
import { LabelPairDemo } from './label.pair.ui'

const meta = { title: 'Ports/Label', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex flex-col gap-4 p-4">
      <Label htmlFor="pair-email">Email</Label>
      <Label className="text-destructive">Custom class</Label>
      <div className="group flex flex-col gap-2" data-disabled="true">
        <Label>Group disabled</Label>
      </div>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={LabelPairDemo} props={{}} /> }
