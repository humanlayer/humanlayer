import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CommentColumn } from '../comment-column.ui'
import {
  COMMENT_THREAD_PAIR_USER,
  COMMENT_THREAD_PAIR_USERS,
  scenarioOf,
} from './comment-thread.pair.ui'

export const CommentColumnPairVariant = Schema.Literals(['empty', 'single', 'stacked', 'resolvable'])
export type CommentColumnPairVariant = typeof CommentColumnPairVariant.Type

export const COMMENT_COLUMN_PAIR_USER = COMMENT_THREAD_PAIR_USER
export const COMMENT_COLUMN_PAIR_USERS = COMMENT_THREAD_PAIR_USERS

export const commentColumnPairData = (variant: CommentColumnPairVariant) => {
  const single = scenarioOf('single')
  const replies = scenarioOf('replies')
  const many = scenarioOf('many')
  if (variant === 'empty') {
    return { inlineComments: new Map(), linePositions: new Map<number, number>() }
  }
  if (variant === 'single') {
    return {
      inlineComments: new Map([[5, [{ root: single.root, replies: single.replies }]]]),
      linePositions: new Map([[5, 80]]),
    }
  }
  // The second anchor sits above where the first thread ends, so it is pushed down.
  return {
    inlineComments: new Map([
      [5, [{ root: replies.root, replies: replies.replies }]],
      [8, [{ root: many.root, replies: many.replies }]],
    ]),
    linePositions: new Map([
      [5, 40],
      [8, 60],
    ]),
  }
}

const CommentColumnPairMessage = UiSchema.TaggedEnum({
  DeletedPairThread: { commentId: Schema.String },
  ResolvedPairThread: { commentId: Schema.String },
})

export const CommentColumnPair = Html.component({
  name: 'CommentColumnPair',
  props: Schema.Struct({ variant: CommentColumnPairVariant }),
  model: Schema.Struct({}),
  message: CommentColumnPairMessage,
}).make({
  init: () => ({}),
  update: {
    DeletedPairThread: ($) => $.model,
    ResolvedPairThread: ($) => $.model,
  },
  view: (h) =>
    h.div.class('h-[600px] relative w-80').children(
      CommentColumn(h, {
        ...commentColumnPairData(h.props.variant),
        onReply: () => undefined,
        onDelete: (commentId) => CommentColumnPairMessage.DeletedPairThread({ commentId }),
        onResolve:
          h.props.variant === 'resolvable'
            ? (commentId) => CommentColumnPairMessage.ResolvedPairThread({ commentId })
            : undefined,
        currentUserId: COMMENT_COLUMN_PAIR_USER,
        userLookup: COMMENT_COLUMN_PAIR_USERS,
      }),
    ),
})
