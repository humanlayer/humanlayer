import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Skeleton } from '../skeleton'
import { SkeletonPairDemo } from './skeleton.pair.ui'

const meta = { title: 'Ports/Skeleton', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex flex-col gap-2 p-4">
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="size-12 rounded-full" />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={SkeletonPairDemo} props={{}} /> }
