import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { CommentsBulkActionsDropdown } from '../comments-bulk-actions-dropdown'
import { CommentsBulkActionsPairDemo } from './comments-bulk-actions-dropdown.pair.ui'

const meta = { title: 'Ports/CommentsBulkActionsDropdown', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const threads = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    rootComment: { id: `c${index}`, contentText: `Comment ${index}`, isResolved: false, createdByUserId: 'u1' },
    replies: [],
  }))

const ReactDemo = ({ count, withAgent, withResolve }: { count: number; withAgent: boolean; withResolve: boolean }) => {
  const [picked, setPicked] = useState('')
  return (
    <div className="flex flex-col gap-2 p-4">
      <div className="flex">
        <CommentsBulkActionsDropdown
          threads={threads(count)}
          onAppendToAgentInput={withAgent ? () => setPicked('send') : undefined}
          onResolveAll={withResolve ? () => setPicked('resolve-all') : undefined}
        />
      </div>
      <p className="text-xs text-muted-foreground">Picked: {picked}</p>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo count={3} withAgent withResolve /> }
export const PortAll: Story = {
  render: () => <Island component={CommentsBulkActionsPairDemo} props={{ threadCount: 3, canSendToAgent: true, canResolveAll: true }} />,
}
export const ReactCopyOnly: Story = { render: () => <ReactDemo count={1} withAgent={false} withResolve={false} /> }
export const PortCopyOnly: Story = {
  render: () => <Island component={CommentsBulkActionsPairDemo} props={{ threadCount: 1, canSendToAgent: false, canResolveAll: false }} />,
}
export const ReactEmpty: Story = { render: () => <ReactDemo count={0} withAgent withResolve /> }
export const PortEmpty: Story = {
  render: () => <Island component={CommentsBulkActionsPairDemo} props={{ threadCount: 0, canSendToAgent: true, canResolveAll: true }} />,
}
