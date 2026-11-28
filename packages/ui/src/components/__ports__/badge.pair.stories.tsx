import type { Meta, StoryObj } from '@storybook/react'
import { Zap } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import { Badge } from '../badge'
import { BadgePairDemo } from './badge.pair.ui'

const meta = { title: 'Ports/Badge', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2 p-4">
      <Badge>Default</Badge>
      <Badge variant="secondary">Secondary</Badge>
      <Badge variant="destructive">Destructive</Badge>
      <Badge variant="outline">Outline</Badge>
      <Badge variant="outline" asChild>
        <span tabIndex={0}>
          <Zap />
          Icon
        </span>
      </Badge>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={BadgePairDemo} props={{}} /> }
