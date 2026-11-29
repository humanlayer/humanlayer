import type { Meta, StoryObj } from '@storybook/react'

import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { DiffCommentThread } from '../diff-review/diff-comment-thread'
import { DIFF_COMMENT_LEAF_FIXTURES } from './diff-comment-leaf.pair.ui'
import { LegacyDiffCommentThread } from './diff-comment-thread.legacy'

const meta: Meta = { title: 'Ports/DiffCommentThread', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const noop = () => {}
const accept = () => Promise.resolve(true)

const { other, own, agent } = DIFF_COMMENT_LEAF_FIXTURES

const open: ProjectedDiffThread = {
  root: other,
  replies: [{ ...own, reply_to_comment_id: other.id }, { ...agent, reply_to_comment_id: other.id }],
  placement: { status: 'current', fileId: 'f1', side: 'new', line: 4 },
}
const outdated: ProjectedDiffThread = {
  ...open,
  placement: { status: 'outdated-inline', fileId: 'f1', side: 'new', line: 4 },
}
const resolved: ProjectedDiffThread = { ...open, root: { ...other, is_resolved: true } }
const resolvedOutdated: ProjectedDiffThread = { ...outdated, root: { ...other, is_resolved: true } }

const interactions = {
  taskId: 'task-1',
  currentUserId: 'user-me',
  onReply: accept,
  onEdit: accept,
  onDelete: noop,
  onCopyLink: noop,
  onResolve: noop,
  onDeliver: noop,
  onDeliveryModeChange: noop,
}

const frame = (children: React.ReactNode) => <div className="w-[560px] py-2">{children}</div>

type Variant = Partial<React.ComponentProps<typeof DiffCommentThread>>
const react = (thread: ProjectedDiffThread, extra: Variant = {}): Story => ({
  render: () => frame(<LegacyDiffCommentThread thread={thread} {...interactions} {...extra} />),
})
const port = (thread: ProjectedDiffThread, extra: Variant = {}): Story => ({
  render: () => frame(<DiffCommentThread thread={thread} {...interactions} {...extra} />),
})

export const ReactOpen: Story = react(open)
export const PortOpen: Story = port(open)
export const ReactOutdatedCopy: Story = react(outdated, { deliveryCapability: { kind: 'copy' }, showReplyShortcut: false })
export const PortOutdatedCopy: Story = port(outdated, { deliveryCapability: { kind: 'copy' }, showReplyShortcut: false })
export const ReactReadOnly: Story = react(open, { taskId: undefined, onReply: undefined, onResolve: undefined, onDeliver: undefined })
export const PortReadOnly: Story = port(open, { taskId: undefined, onReply: undefined, onResolve: undefined, onDeliver: undefined })
export const ReactResolved: Story = react(resolved)
export const PortResolved: Story = port(resolved)
export const ReactResolvedOutdated: Story = react(resolvedOutdated)
export const PortResolvedOutdated: Story = port(resolvedOutdated)
export const ReactReplyRequested: Story = react(open, { replyRequest: { rootId: other.id, requestId: 1 } })
export const PortReplyRequested: Story = port(open, { replyRequest: { rootId: other.id, requestId: 1 } })
export const ReactResolvedReplyRequested: Story = react(resolved, { replyRequest: { rootId: other.id, requestId: 1 } })
export const PortResolvedReplyRequested: Story = port(resolved, { replyRequest: { rootId: other.id, requestId: 1 } })
