import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { CommentVisibility } from '../../artifact-viewer-v2/comments/comment-visibility'
import { ArtifactCommentRailComposition } from '../../artifact-viewer-v2/comments/ArtifactCommentRailComposition.ui'
import type { ProjectedCommentThread } from '../../artifact-viewer-v2/comments/project-comments'
import { createMockComment } from '../__stories__/comment-fixtures'

export const RAIL_PAIR_USER = 'user_pair_1'

// Fixed once so the React and port stories draw the same "4h ago".
const HOURS_AGO = BigInt(Date.now() - 4 * 60 * 60_000)
const MINUTES_AGO = BigInt(Date.now() - 12 * 60_000)

export const RailPairVariant = Schema.Literals(['open', 'all', 'resolved', 'empty', 'composer', 'readonly'])
export type RailPairVariant = Schema.Schema.Type<typeof RailPairVariant>

const thread = (
  id: string,
  text: string,
  overrides: { resolved?: boolean; outdated?: boolean; unverified?: boolean; replyCount?: number },
): ProjectedCommentThread => ({
  root: createMockComment({
    id,
    created_by_user_id: RAIL_PAIR_USER,
    created_at: HOURS_AGO,
    content_text: text,
    is_resolved: overrides.resolved ?? false,
  }),
  replies: Array.from({ length: overrides.replyCount ?? 0 }, (_, index) => ({
    id: `${id}-reply-${index}`,
    contentText: index === 0 ? 'Looks right to me.' : 'Fixed in the next commit.',
    contentJson: null,
    createdAt: MINUTES_AGO,
    createdByUserId: index === 0 ? 'user_pair_2' : RAIL_PAIR_USER,
    createdByAgent: index === 1,
    authorName: index === 0 ? 'Bob Park' : index === 1 ? 'Agent' : 'Dana Reviewer',
    authorAvatarUrl: null,
    isUnverified: index === 0 && overrides.unverified === true,
  })),
  authorName: 'Dana Reviewer',
  authorAvatarUrl: null,
  isUnverified: overrides.unverified ?? false,
  participants: [],
  placement: overrides.outdated ? { status: 'outdated' } : { status: 'resolved', from: 1, to: 5 },
})

const OPEN_THREADS = [
  thread('rail-open-1', 'This section needs a link to the sync design doc.', { replyCount: 2, unverified: true }),
  thread('rail-open-2', 'The anchor for this one moved.', { outdated: true }),
]
const RESOLVED_THREADS = [thread('rail-resolved-1', 'Done in the last commit.', { resolved: true, replyCount: 1 })]

export interface RailPairScenario {
  readonly threads: ProjectedCommentThread[]
  readonly resolvedThreads: ProjectedCommentThread[]
  readonly visibility: CommentVisibility
  readonly replyComposerRootId: string | null
  // With the callbacks the live rail gets (replying, resolving, deleting...), or none.
  readonly interactive: boolean
}

export const scenarioOf = (variant: RailPairVariant): RailPairScenario => {
  switch (variant) {
    case 'open':
      return { threads: OPEN_THREADS, resolvedThreads: RESOLVED_THREADS, visibility: 'open', replyComposerRootId: null, interactive: true }
    case 'all':
      return { threads: OPEN_THREADS, resolvedThreads: RESOLVED_THREADS, visibility: 'all', replyComposerRootId: null, interactive: true }
    case 'resolved':
      return { threads: OPEN_THREADS, resolvedThreads: RESOLVED_THREADS, visibility: 'resolved', replyComposerRootId: null, interactive: true }
    case 'empty':
      return { threads: [], resolvedThreads: [], visibility: 'open', replyComposerRootId: null, interactive: true }
    case 'composer':
      return { threads: OPEN_THREADS, resolvedThreads: RESOLVED_THREADS, visibility: 'open', replyComposerRootId: 'rail-open-1', interactive: true }
    case 'readonly':
      return { threads: OPEN_THREADS, resolvedThreads: RESOLVED_THREADS, visibility: 'all', replyComposerRootId: null, interactive: false }
  }
}

export const railFrame = { width: '22rem', height: '40rem' } as const

export const submitReply = async () => true
export const editComment = async () => ({ success: true })
export const canDeleteComment = () => true

const Message = UiSchema.TaggedEnum({ ChangedRail: {} })

// Every callback sends a message that changes nothing, as the React story's no-op callbacks do.
export const RailCompositionPairDemo = Html.component({
  name: 'RailCompositionPairDemo',
  props: Schema.Struct({ variant: RailPairVariant }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { ChangedRail: ($) => $.model },
  view: (h) => {
    const scenario = scenarioOf(h.props.variant)
    const changed = () => Message.ChangedRail()
    const interactive = scenario.interactive
    return h.div.style(railFrame).children(
      ArtifactCommentRailComposition(h, {
        threads: scenario.threads,
        resolvedThreads: scenario.resolvedThreads,
        visibility: scenario.visibility,
        onVisibilityChange: changed,
        replyComposerRootId: scenario.replyComposerRootId,
        openReplyComposer: interactive ? changed : undefined,
        closeReplyComposer: interactive ? changed : undefined,
        submitReply: interactive ? submitReply : undefined,
        currentUserId: RAIL_PAIR_USER,
        currentUserDisplayName: 'Dana Reviewer',
        editComment: interactive ? editComment : undefined,
        canDeleteComment: interactive ? canDeleteComment : undefined,
        onRequestDelete: interactive ? changed : undefined,
        onInspectGuestIdentity: interactive ? changed : undefined,
        activateThread: interactive ? changed : undefined,
        hoverThread: interactive ? changed : undefined,
        resolveThread: interactive ? changed : undefined,
        reopenThread: interactive ? changed : undefined,
        copyThreadLink: interactive ? changed : undefined,
        renderDeliveryControl: interactive
          ? (thread) =>
              h.button
                .attr('type', 'button')
                .class('artifact-viewer-v2-comment-thread-action')
                .children(`Send ${thread.root.id}`)
          : undefined,
        footer: [h.p.class('artifact-viewer-v2-review-rail-empty').children('Footer')],
      }),
    )
  },
})
