import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ResolvedCommentSection } from '../resolved-comment-section.ui'
import { COMMENT_THREAD_PAIR_USER, COMMENT_THREAD_PAIR_USERS, scenarioOf } from './comment-thread.pair.ui'

export const ResolvedCommentSectionPairVariant = Schema.Literals(['empty', 'resolved', 'actions'])
export type ResolvedCommentSectionPairVariant = typeof ResolvedCommentSectionPairVariant.Type

export const RESOLVED_SECTION_PAIR_USER = COMMENT_THREAD_PAIR_USER
export const RESOLVED_SECTION_PAIR_USERS = COMMENT_THREAD_PAIR_USERS

export const resolvedSectionPairThreads = (variant: ResolvedCommentSectionPairVariant) => {
  if (variant === 'empty') {
    return []
  }
  const resolved = scenarioOf('resolved')
  const actions = scenarioOf('actions')
  return [
    { root: resolved.root, replies: resolved.replies },
    { root: { ...actions.root, id: 'pair-thread-resolved-second', is_resolved: true }, replies: [] },
  ]
}

const ResolvedCommentSectionPairMessage = UiSchema.TaggedEnum({
  DeletedPairThread: { commentId: Schema.String },
  EditedPairThread: { commentId: Schema.String },
  UnresolvedPairThread: { commentId: Schema.String },
})

export const ResolvedCommentSectionPair = Html.component({
  name: 'ResolvedCommentSectionPair',
  props: Schema.Struct({ variant: ResolvedCommentSectionPairVariant }),
  model: Schema.Struct({}),
  message: ResolvedCommentSectionPairMessage,
}).make({
  init: () => ({}),
  update: {
    DeletedPairThread: ($) => $.model,
    EditedPairThread: ($) => $.model,
    UnresolvedPairThread: ($) => $.model,
  },
  view: (h) => {
    const withActions = h.props.variant === 'actions'
    return h.div.class('w-80').children(
      ResolvedCommentSection(h, {
        threads: resolvedSectionPairThreads(h.props.variant),
        onReply: () => undefined,
        onDelete: (commentId) => ResolvedCommentSectionPairMessage.DeletedPairThread({ commentId }),
        onEdit: withActions
          ? (commentId) => ResolvedCommentSectionPairMessage.EditedPairThread({ commentId })
          : undefined,
        onUnresolve: withActions
          ? (commentId) => ResolvedCommentSectionPairMessage.UnresolvedPairThread({ commentId })
          : undefined,
        currentUserId: RESOLVED_SECTION_PAIR_USER,
        userLookup: RESOLVED_SECTION_PAIR_USERS,
      }),
    )
  },
})
