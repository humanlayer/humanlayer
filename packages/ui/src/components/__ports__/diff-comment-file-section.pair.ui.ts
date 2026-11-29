import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { DiffCommentFileSection } from '../diff-review/diff-comment-file-section.ui'
import { DIFF_COMMENT_LEAF_FIXTURES } from './diff-comment-leaf.pair.ui'

const { other, own, agent } = DIFF_COMMENT_LEAF_FIXTURES

const open: ProjectedDiffThread = {
  root: other,
  replies: [
    { ...own, reply_to_comment_id: other.id },
    { ...agent, reply_to_comment_id: other.id },
  ],
  placement: { status: 'current', fileId: 'f1', side: 'new', line: 4 },
}
const second: ProjectedDiffThread = {
  root: { ...other, id: 'comment-second', content_text: 'A second thread on the same file.' },
  replies: [],
  placement: { status: 'outdated-inline', fileId: 'f1', side: 'new', line: 9 },
}

export const DiffCommentFileSectionPairVariant = Schema.Literals(['empty', 'file', 'missing', 'readonly'])
export type DiffCommentFileSectionPairVariant = typeof DiffCommentFileSectionPairVariant.Type

export const diffCommentFileSectionPairThreads = (variant: DiffCommentFileSectionPairVariant) =>
  variant === 'empty' ? [] : [open, second]

export const diffCommentFileSectionPairLocation = (variant: DiffCommentFileSectionPairVariant) =>
  variant === 'missing' ? { repoId: 'repo-1', path: 'src/gone.ts', missing: true } : {}

export const DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT = () => Promise.resolve(true)

const DiffCommentFileSectionPairMessage = UiSchema.TaggedEnum({
  RequestedPairAction: { name: Schema.String },
})

export const DiffCommentFileSectionPair = Html.component({
  name: 'DiffCommentFileSectionPair',
  props: Schema.Struct({ variant: DiffCommentFileSectionPairVariant }),
  model: Schema.Struct({}),
  message: DiffCommentFileSectionPairMessage,
}).make({
  init: () => ({}),
  update: { RequestedPairAction: ($) => $.model },
  view: (h) => {
    const { variant } = h.props
    const act = (name: string) => () => DiffCommentFileSectionPairMessage.RequestedPairAction({ name })
    return h.div.class('w-[560px]').children(
      DiffCommentFileSection(h, {
        ...diffCommentFileSectionPairLocation(variant),
        threads: diffCommentFileSectionPairThreads(variant),
        interactions:
          variant === 'readonly'
            ? { currentUserId: 'user-me', onDelete: act('delete'), onCopyLink: act('copy-link') }
            : {
                taskId: 'task-1',
                currentUserId: 'user-me',
                onReply: DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT,
                onEdit: DIFF_COMMENT_FILE_SECTION_PAIR_ACCEPT,
                onDelete: act('delete'),
                onCopyLink: act('copy-link'),
                onResolve: act('resolve'),
                onDeliver: act('deliver'),
                onDeliveryModeChange: act('delivery-mode'),
              },
      }),
    )
  },
})
