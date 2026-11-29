import type { Html } from '@effect/ui/html'

import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { type DiffCommentThreadInteractions, DiffCommentThreadWith } from './diff-comment-thread.ui'

// `DiffCommentFileSection(h, { repoId?, path?, threads, missing?, interactions })` returns null when there are no threads.
// `interactions` is what React spread (`DiffCommentThreadInteractionProps`); the callbacks that only report become message makers.
export const DiffCommentFileSection = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly repoId?: string | undefined
    readonly path?: string | undefined
    readonly threads: readonly ProjectedDiffThread[]
    readonly missing?: boolean | undefined
    readonly interactions: DiffCommentThreadInteractions<Msg>
  },
) => {
  if (input.threads.length === 0) {
    return null
  }
  return h.section
    .class('border-b border-border py-2')
    .attr(
      'aria-label',
      input.missing === true ? `Comments for missing file ${input.repoId}/${input.path}` : 'File comments',
    )
    .children(
      input.threads.map((thread) =>
        DiffCommentThreadWith(h, { key: thread.root.id, thread, interactions: input.interactions }),
      ),
    )
}
