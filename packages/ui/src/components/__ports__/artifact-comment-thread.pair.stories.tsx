import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { ArtifactCommentReply } from '../../artifact-viewer-v2/comments/ArtifactCommentReply'
import { ArtifactCommentThread } from '../../artifact-viewer-v2/comments/ArtifactCommentThread'
import { UnverifiedIdentityBadge } from '../../artifact-viewer-v2/comments/UnverifiedIdentityBadge'
import { Island } from '../../effect-ui/Island'
import {
  ArtifactCommentReplyDemo,
  type ArtifactCommentReplyVariant,
  ArtifactCommentThreadDemo,
  type ArtifactCommentThreadVariant,
  PAIR_CONTENT_JSON,
  PAIR_CREATED_AT,
} from './artifact-comment-thread.pair.ui'

const meta = { title: 'Ports/ArtifactCommentThread', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const noEdit = async () => ({ success: true })

function ReactThread({ variant }: { variant: typeof ArtifactCommentThreadVariant.Type }) {
  const owned = variant === 'owned'
  const withReplies = variant === 'replies'
  const withActions = variant === 'actions'
  return (
    <div className="w-72">
      <ArtifactCommentThread
        authorName="Dana Reviewer"
        authorAvatarUrl={null}
        authorBadge={withReplies ? <UnverifiedIdentityBadge /> : undefined}
        createdAt={PAIR_CREATED_AT}
        contentText="This section needs a link to the sync design doc."
        kind={variant === 'deletion' || variant === 'approval' ? variant : 'comment'}
        active={variant === 'active'}
        outdated={variant === 'outdated'}
        originalText={variant === 'outdated' ? 'The sync layer reconciles on reconnect.' : undefined}
        resolved={variant === 'resolved'}
        onActivate={noop}
        onHoverChange={noop}
        onJumpTo={withActions || withReplies ? noop : undefined}
        onResolve={withActions || withReplies ? noop : undefined}
        onReopen={variant === 'resolved' ? noop : undefined}
        onReply={withActions || withReplies ? noop : undefined}
        onCopyLink={withActions ? noop : undefined}
        deliveryControl={
          withActions ? (
            <button type="button" className="artifact-viewer-v2-comment-thread-action">
              Send
            </button>
          ) : undefined
        }
        commentId={owned ? 'root-owned' : undefined}
        contentJson={PAIR_CONTENT_JSON as never}
        onEditComment={owned ? noEdit : undefined}
      >
        {withReplies ? (
          <div className="artifact-viewer-v2-comment-thread-replies">
            <ArtifactCommentReply
              authorName="Agent"
              authorAvatarUrl={null}
              createdAt={PAIR_CREATED_AT}
              contentText="Added the link."
              createdByAgent
              active={false}
              onActivate={noop}
              onHoverChange={noop}
            />
          </div>
        ) : undefined}
      </ArtifactCommentThread>
    </div>
  )
}

function ReactReply({ variant }: { variant: typeof ArtifactCommentReplyVariant.Type }) {
  const owned = variant === 'owned'
  return (
    <div className="w-72">
      <ArtifactCommentReply
        authorName={variant === 'agent' ? 'Agent' : 'Dana Reviewer'}
        authorAvatarUrl={null}
        createdAt={PAIR_CREATED_AT}
        contentText="Agreed — I will link the sync design doc here."
        createdByAgent={variant === 'agent'}
        isUnverified={variant === 'unverified'}
        onInspectIdentity={variant === 'unverified' ? noop : undefined}
        active={variant === 'active'}
        onActivate={noop}
        onHoverChange={noop}
        commentId={owned ? 'reply-owned' : undefined}
        contentJson={PAIR_CONTENT_JSON as never}
        onEditComment={owned ? noEdit : undefined}
      />
    </div>
  )
}

const thread = (variant: typeof ArtifactCommentThreadVariant.Type): Story => ({
  render: () => <Island component={ArtifactCommentThreadDemo} props={{ variant }} />,
})
const reply = (variant: typeof ArtifactCommentReplyVariant.Type): Story => ({
  render: () => <Island component={ArtifactCommentReplyDemo} props={{ variant }} />,
})

export const ReactRoot: Story = { render: () => <ReactThread variant="root" /> }
export const PortRoot = thread('root')
export const ReactOwned: Story = { render: () => <ReactThread variant="owned" /> }
export const PortOwned = thread('owned')
export const ReactActions: Story = { render: () => <ReactThread variant="actions" /> }
export const PortActions = thread('actions')
export const ReactResolved: Story = { render: () => <ReactThread variant="resolved" /> }
export const PortResolved = thread('resolved')
export const ReactDeletion: Story = { render: () => <ReactThread variant="deletion" /> }
export const PortDeletion = thread('deletion')
export const ReactApproval: Story = { render: () => <ReactThread variant="approval" /> }
export const PortApproval = thread('approval')
export const ReactOutdated: Story = { render: () => <ReactThread variant="outdated" /> }
export const PortOutdated = thread('outdated')
export const ReactActive: Story = { render: () => <ReactThread variant="active" /> }
export const PortActive = thread('active')
export const ReactReplies: Story = { render: () => <ReactThread variant="replies" /> }
export const PortReplies = thread('replies')

export const ReactReplyHuman: Story = { render: () => <ReactReply variant="human" /> }
export const PortReplyHuman = reply('human')
export const ReactReplyAgent: Story = { render: () => <ReactReply variant="agent" /> }
export const PortReplyAgent = reply('agent')
export const ReactReplyOwned: Story = { render: () => <ReactReply variant="owned" /> }
export const PortReplyOwned = reply('owned')
export const ReactReplyUnverified: Story = { render: () => <ReactReply variant="unverified" /> }
export const PortReplyUnverified = reply('unverified')
export const ReactReplyActive: Story = { render: () => <ReactReply variant="active" /> }
export const PortReplyActive = reply('active')
