import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ResetReviewDialog } from '../diff-review/reset-review-dialog'
import { ResetReviewDialogPairDemo } from './reset-review-dialog.pair.ui'

const meta = { title: 'Ports/ResetReviewDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const none = () => undefined

export const ReactOpen: Story = {
  render: () => <ResetReviewDialog open onOpenChange={none} onConfirm={none} />,
}
export const PortOpen: Story = {
  render: () => <Island component={ResetReviewDialogPairDemo} props={{ open: true }} />,
}
export const ReactClosed: Story = {
  render: () => <ResetReviewDialog open={false} onOpenChange={none} onConfirm={none} />,
}
export const PortClosed: Story = {
  render: () => <Island component={ResetReviewDialogPairDemo} props={{ open: false }} />,
}
