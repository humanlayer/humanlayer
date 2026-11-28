import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { Card, CardContent } from '../card'
import { LoadingStatusBar } from '../loading-status-bar'
import { LoadingStatusBarDemo } from './loading-status-bar.pair.ui'

const meta = {
  title: 'Ports/LoadingStatusBar',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const Skeleton = () => (
  <CardContent className="p-4">
    <div className="space-y-2">
      <div className="h-3 w-3/4 bg-muted rounded" />
      <div className="h-3 w-1/2 bg-muted rounded" />
      <div className="h-3 w-2/3 bg-muted rounded" />
    </div>
  </CardContent>
)

export const ReactCustom: Story = {
  render: () => (
    <Card className="relative w-80 h-48">
      <Skeleton />
      <LoadingStatusBar isLoading>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-primary rounded-full animate-pulse" />
          <span>Processing request...</span>
        </div>
      </LoadingStatusBar>
    </Card>
  ),
}

export const PortCustom: Story = {
  render: () => <Island component={LoadingStatusBarDemo} props={{}} />,
}

export const ReactTransparent: Story = {
  render: () => (
    <Card className="relative w-80 h-48">
      <Skeleton />
      <LoadingStatusBar isLoading className="bg-transparent">
        Working
      </LoadingStatusBar>
    </Card>
  ),
}

export const PortTransparent: Story = {
  render: () => <Island component={LoadingStatusBarDemo} props={{ plain: true }} />,
}
