import type { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'

import { CommentThread } from './comment-thread.ui'
import type { UserInfo } from './comment-thread.ui'

interface CommentThreadData {
  readonly root: ArtifactComment
  readonly replies: ArtifactComment[]
}

interface PositionedThreads {
  readonly lineNumber: number
  readonly threads: ReadonlyArray<CommentThreadData>
  readonly top: number
}

// Sort entries by line number, then compute push-down positions
const positionThreads = (
  inlineComments: ReadonlyMap<number, ReadonlyArray<CommentThreadData>>,
  linePositions: ReadonlyMap<number, number>,
): PositionedThreads[] => {
  const entries = [...inlineComments.entries()].sort(([a], [b]) => a - b)
  const result: PositionedThreads[] = []
  let previousBottom = 0
  const gap = 8

  for (const [lineNumber, threads] of entries) {
    const anchorY = linePositions.get(lineNumber) ?? 0
    const top = Math.max(anchorY, previousBottom + gap)
    result.push({ lineNumber, threads, top })
    // Estimate height: React did not measure either
    previousBottom = top + threads.length * 120
  }

  return result
}

// `CommentColumn(h, { inlineComments, linePositions, onReply, onDelete, onResolve?, currentUserId, userLookup? })`.
// `onDelete` and `onResolve` return the parent's message; `onReply` keeps its React shape (a thread reads its answer).
export const CommentColumn = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly inlineComments: ReadonlyMap<number, ReadonlyArray<CommentThreadData>>
    readonly linePositions: ReadonlyMap<number, number>
    readonly onReply: (parentCommentId: string, contentText: string, contentJson: string) => boolean | void
    readonly onDelete: (commentId: string) => Msg
    readonly onResolve?: ((commentId: string) => Msg) | undefined
    readonly currentUserId: string
    readonly userLookup?: Map<string, UserInfo> | undefined
  },
) => {
  const { onDelete, onResolve } = input
  return h.div.class('relative w-80').children(
    positionThreads(input.inlineComments, input.linePositions).map(({ lineNumber, threads, top }) =>
      h.div
        .key(String(lineNumber))
        .class('absolute left-0 right-0 space-y-3')
        .style({ top: `${top}px` })
        .children(
          threads.map(({ root, replies }) =>
            CommentThread(h, {
              key: root.id,
              props: {
                rootComment: root,
                replies,
                onReply: input.onReply,
                canResolve: onResolve !== undefined,
                currentUserId: input.currentUserId,
                userLookup: input.userLookup,
              },
              onEmit: {
                Deleted: ({ commentId }) => onDelete(commentId),
                Edited: () => undefined,
                Resolved: ({ commentId }) => onResolve?.(commentId),
                Unresolved: () => undefined,
                Collapsed: () => undefined,
                RequestedAppendToAgentInput: () => undefined,
              },
            }),
          ),
        ),
    ),
  )
}
