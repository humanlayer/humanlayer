import type { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'

import { CommentThread } from './comment-thread.ui'
import type { UserInfo } from './comment-thread.ui'

// `ResolvedCommentSection(h, { threads, onReply, onDelete, onEdit?, onUnresolve?, currentUserId, userLookup? })` returns null when there are no threads.
// `onDelete`, `onEdit` and `onUnresolve` return the parent's message; `onReply` keeps its React shape (a thread reads its answer).
export const ResolvedCommentSection = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly threads: ReadonlyArray<{ readonly root: ArtifactComment; readonly replies: ArtifactComment[] }>
    readonly onReply: (parentCommentId: string, contentText: string, contentJson: string) => boolean | void
    readonly onDelete: (commentId: string) => Msg
    readonly onEdit?: ((commentId: string, contentText: string, contentJson: string) => Msg) | undefined
    readonly onUnresolve?: ((commentId: string) => Msg) | undefined
    readonly currentUserId: string
    readonly userLookup?: Map<string, UserInfo> | undefined
  },
) => {
  if (input.threads.length === 0) {
    return null
  }
  const { onDelete, onEdit, onUnresolve } = input
  return h.div.class('space-y-3').children(
    input.threads.map(({ root, replies }) =>
      CommentThread(h, {
        key: root.id,
        props: {
          rootComment: root,
          replies,
          onReply: input.onReply,
          canEdit: onEdit !== undefined,
          canUnresolve: onUnresolve !== undefined,
          currentUserId: input.currentUserId,
          userLookup: input.userLookup,
        },
        onEmit: {
          Deleted: ({ commentId }) => onDelete(commentId),
          Edited: ({ commentId, contentText, contentJson }) => onEdit?.(commentId, contentText, contentJson),
          Resolved: () => undefined,
          Unresolved: ({ commentId }) => onUnresolve?.(commentId),
          Collapsed: () => undefined,
          RequestedAppendToAgentInput: () => undefined,
        },
      }),
    ),
  )
}
