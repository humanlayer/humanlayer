import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactCommentReply } from '../../artifact-viewer-v2/comments/ArtifactCommentReply.ui'
import { ArtifactCommentThread } from '../../artifact-viewer-v2/comments/ArtifactCommentThread.ui'
import { UnverifiedIdentityBadge } from '../../artifact-viewer-v2/comments/UnverifiedIdentityBadge.ui'

// Fixed once so the React and port stories draw the same "4m ago".
export const PAIR_CREATED_AT = BigInt(Date.now() - 4 * 60_000)
export const PAIR_CONTENT_JSON = { type: 'doc', content: [{ type: 'paragraph' }] }

export const ArtifactCommentThreadVariant = Schema.Literals([
  'root',
  'owned',
  'actions',
  'resolved',
  'deletion',
  'approval',
  'outdated',
  'active',
  'replies',
])

export const ArtifactCommentReplyVariant = Schema.Literals(['human', 'agent', 'owned', 'unverified', 'active'])

const noEdit = async () => ({ success: true })

export const ArtifactCommentThreadDemo = Html.component({
  name: 'ArtifactCommentThreadDemo',
  props: Schema.Struct({ variant: ArtifactCommentThreadVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { variant } = h.props
    const base = {
      authorName: 'Dana Reviewer',
      authorAvatarUrl: null,
      createdAt: PAIR_CREATED_AT,
      contentText: 'This section needs a link to the sync design doc.',
      kind: 'comment' as const,
      active: variant === 'active',
      outdated: variant === 'outdated',
    }
    const owned = variant === 'owned'
    return h.div.class('w-72').children(
      ArtifactCommentThread(h, {
        key: 'thread',
        props: {
          ...base,
          kind: variant === 'deletion' || variant === 'approval' ? variant : 'comment',
          originalText: variant === 'outdated' ? 'The sync layer reconciles on reconnect.' : undefined,
          resolved: variant === 'resolved',
          jumpable: variant === 'actions' || variant === 'replies',
          resolvable: variant === 'actions' || variant === 'replies',
          reopenable: variant === 'resolved',
          replyable: variant === 'actions' || variant === 'replies',
          copyLinkable: variant === 'actions',
          hasDeliveryControl: variant === 'actions',
          commentId: owned ? 'root-owned' : undefined,
          contentJson: PAIR_CONTENT_JSON,
          onEditComment: owned ? noEdit : undefined,
        },
        onEmit: {
          Activated: () => undefined,
          ChangedHover: () => undefined,
          RequestedJumpTo: () => undefined,
          RequestedReply: () => undefined,
          RequestedResolve: () => undefined,
          RequestedReopen: () => undefined,
          RequestedDelete: () => undefined,
          RequestedCopyLink: () => undefined,
        },
        slots: {
          authorBadge: variant === 'replies' ? UnverifiedIdentityBadge(h) : undefined,
          children:
            variant === 'replies'
              ? h.div.class('artifact-viewer-v2-comment-thread-replies').children(
                  ArtifactCommentReply(h, {
                    key: 'reply',
                    props: {
                      authorName: 'Agent',
                      authorAvatarUrl: null,
                      createdAt: PAIR_CREATED_AT,
                      contentText: 'Added the link.',
                      createdByAgent: true,
                      active: false,
                    },
                    onEmit: {
                      Activated: () => undefined,
                      ChangedHover: () => undefined,
                      RequestedInspectIdentity: () => undefined,
                      RequestedDelete: () => undefined,
                    },
                  }),
                )
              : undefined,
          deliveryControl:
            variant === 'actions'
              ? h.button.attr('type', 'button').class('artifact-viewer-v2-comment-thread-action').children('Send')
              : undefined,
        },
      }),
    )
  },
})

export const ArtifactCommentReplyDemo = Html.component({
  name: 'ArtifactCommentReplyDemo',
  props: Schema.Struct({ variant: ArtifactCommentReplyVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { variant } = h.props
    const owned = variant === 'owned'
    return h.div.class('w-72').children(
      ArtifactCommentReply(h, {
        key: 'reply',
        props: {
          authorName: variant === 'agent' ? 'Agent' : 'Dana Reviewer',
          authorAvatarUrl: null,
          createdAt: PAIR_CREATED_AT,
          contentText: 'Agreed — I will link the sync design doc here.',
          createdByAgent: variant === 'agent',
          isUnverified: variant === 'unverified',
          inspectable: variant === 'unverified',
          active: variant === 'active',
          commentId: owned ? 'reply-owned' : undefined,
          contentJson: PAIR_CONTENT_JSON,
          onEditComment: owned ? noEdit : undefined,
        },
        onEmit: {
          Activated: () => undefined,
          ChangedHover: () => undefined,
          RequestedInspectIdentity: () => undefined,
          RequestedDelete: () => undefined,
        },
      }),
    )
  },
})
