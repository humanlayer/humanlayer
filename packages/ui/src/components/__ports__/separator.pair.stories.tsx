import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Separator } from '../separator'
import { SeparatorPairDemo } from './separator.pair.ui'

const meta = { title: 'Ports/Separator', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-4 p-4">
      <div>
        Above
        <Separator className="my-2" />
        Below
      </div>
      <div className="flex h-6 items-center gap-2">
        Left
        <Separator orientation="vertical" />
        Right
      </div>
      <Separator decorative={false} className="bg-accent" />
      <Separator orientation="vertical" decorative={false} className="h-8" />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={SeparatorPairDemo} props={{}} /> }
