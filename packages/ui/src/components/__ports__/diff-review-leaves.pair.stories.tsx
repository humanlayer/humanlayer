import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffHotkeyFooter } from '../diff-review/DiffHotkeyFooter'
import { DiffLoadingSkeleton } from '../diff-review/diff-loading-skeleton'
import { ReviewProgress } from '../diff-review/review-progress'
import {
  DiffHotkeyFooterDemo,
  DiffLoadingSkeletonDemo,
  ReviewProgressDemo,
} from './diff-review-leaves.pair.ui'

const meta: Meta = { title: 'Ports/DiffReviewLeaves', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

export const ReactProgress: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-3 p-4">
      <ReviewProgress reviewed={0} total={0} />
      <ReviewProgress reviewed={0} total={12} />
      <ReviewProgress reviewed={5} total={12} className="opacity-80" />
      <ReviewProgress reviewed={12} total={12} />
      <ReviewProgress reviewed={20} total={12} />
    </div>
  ),
}

export const PortProgress: Story = { render: () => <Island component={ReviewProgressDemo} props={{}} /> }

export const ReactSkeleton: Story = {
  render: () => (
    <div className="flex w-[640px] flex-col gap-4 p-4">
      <DiffLoadingSkeleton diffStyle="unified" />
      <DiffLoadingSkeleton diffStyle="split" />
    </div>
  ),
}

export const PortSkeleton: Story = { render: () => <Island component={DiffLoadingSkeletonDemo} props={{}} /> }

export const ReactHotkeyFooter: Story = {
  render: () => (
    <div className="flex w-[420px] flex-col gap-3 p-4">
      <DiffHotkeyFooter canExtendRange={false} isFullscreen={false} />
      <DiffHotkeyFooter canExtendRange isFullscreen={false} />
      <DiffHotkeyFooter canExtendRange={false} isFullscreen />
      <DiffHotkeyFooter canExtendRange isFullscreen />
    </div>
  ),
}

export const PortHotkeyFooter: Story = { render: () => <Island component={DiffHotkeyFooterDemo} props={{}} /> }
