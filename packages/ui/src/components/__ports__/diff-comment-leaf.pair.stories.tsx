import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffCommentLeaf } from '../diff-review/diff-comment-leaf'
import { DiffCommentLeaf as DiffCommentLeafPort } from '../diff-review/diff-comment-leaf.ui'
import { DIFF_COMMENT_LEAF_FIXTURES } from './diff-comment-leaf.pair.ui'

const meta: Meta = { title: 'Ports/DiffCommentLeaf', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const noop = () => {}
const accept = () => Promise.resolve(true)

const Frame = ({ children }: { children: React.ReactNode }) => (
  <article className="@container mx-4 my-4 w-[480px] divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
    {children}
  </article>
)

const React_ = ({ which, outdated }: { which: keyof typeof DIFF_COMMENT_LEAF_FIXTURES; outdated?: boolean }) => (
  <Frame>
    <DiffCommentLeaf
      comment={DIFF_COMMENT_LEAF_FIXTURES[which]}
      rootCommentId="comment-1"
      outdated={outdated}
      currentUserId="user-me"
      onCopyLink={noop}
      onEdit={accept}
      onDelete={noop}
    />
  </Frame>
)

const Port_ = ({ which, outdated }: { which: keyof typeof DIFF_COMMENT_LEAF_FIXTURES; outdated?: boolean }) => (
  <Frame>
    <Island
      component={DiffCommentLeafPort}
      props={{
        comment: DIFF_COMMENT_LEAF_FIXTURES[which],
        rootCommentId: 'comment-1',
        outdated,
        currentUserId: 'user-me',
        canCopyLink: true,
        canDelete: true,
        onEdit: accept,
      }}
    />
  </Frame>
)

export const ReactOther: Story = { render: () => <React_ which="other" /> }
export const PortOther: Story = { render: () => <Port_ which="other" /> }
export const ReactOwnOutdated: Story = { render: () => <React_ which="own" outdated /> }
export const PortOwnOutdated: Story = { render: () => <Port_ which="own" outdated /> }
export const ReactAgent: Story = { render: () => <React_ which="agent" /> }
export const PortAgent: Story = { render: () => <Port_ which="agent" /> }
export const ReactDeleted: Story = { render: () => <React_ which="deleted" /> }
export const PortDeleted: Story = { render: () => <Port_ which="deleted" /> }
