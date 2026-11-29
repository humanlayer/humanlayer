import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { type CodeViewStackFile } from '../diff-review/code-view-stack'
import { CodeViewStack } from '../diff-review/code-view-stack.ui'
import { pairComparisons, pairFiles, pairProjectedComments, pairTaskId } from './code-view-stack.pair.data'

const Toggle = Schema.Struct({ id: Schema.String, on: Schema.Boolean })

const toggled = (current: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(current)
  if (on) {
    next.add(id)
  } else {
    next.delete(id)
  }
  return next
}

export const CodeViewStackPairDemo = Html.component({
  name: 'CodeViewStackPairDemo',
  props: Schema.Struct({
    diffStyle: Schema.Literals(['unified', 'split']),
    withComments: Schema.Boolean,
    initiallyCollapsed: Schema.Boolean,
  }),
  model: Schema.Struct({
    reviewedIds: opaque<ReadonlySet<string>>(),
    collapsedIds: opaque<ReadonlySet<string>>(),
  }),
  message: Schema.Union([
    Schema.TaggedStruct('ChangedReviewedFile', Toggle.fields),
    Schema.TaggedStruct('ChangedCollapsedFile', Toggle.fields),
  ]),
}).make({
  init: ({ props }) => ({
    reviewedIds: new Set<string>(),
    collapsedIds: props.initiallyCollapsed ? new Set(['alpha']) : new Set<string>(),
  }),
  update: {
    ChangedReviewedFile: ($, { id, on }) => $.evolve({ reviewedIds: (current) => toggled(current, id, on) }),
    ChangedCollapsedFile: ($, { id, on }) => $.evolve({ collapsedIds: (current) => toggled(current, id, on) }),
  },
  view: (h, model) => {
    const files: readonly CodeViewStackFile[] = pairFiles
    return h.div
      .class('flex h-screen flex-col')
      .children(
        CodeViewStack(h, {
          props: {
            files,
            comparisons: pairComparisons,
            diffStyle: h.props.diffStyle,
            comments: h.props.withComments ? pairProjectedComments() : undefined,
            taskId: h.props.withComments ? pairTaskId : undefined,
            reviewedIds: model.reviewedIds,
            collapsedIds: model.collapsedIds,
            onReplyComment: async () => true,
            canResolveComment: true,
            canDeliverThread: true,
          },
          onEmit: {
            MovedPointer: () => undefined,
            PointedTarget: () => undefined,
            ChangedPointerRange: () => undefined,
            RequestedPointerReviewAction: () => undefined,
            ChangedReviewed: ({ fileId, reviewed }) => ({ _tag: 'ChangedReviewedFile', id: fileId, on: reviewed }),
            ChangedCollapsed: ({ fileId, collapsed }) => ({ _tag: 'ChangedCollapsedFile', id: fileId, on: collapsed }),
            RequestedOpenInEditor: () => undefined,
            RequestedCopyFileLink: () => undefined,
            RequestedCopyFilePath: () => undefined,
            RequestedCopyCommentLink: () => undefined,
            RequestedDeleteComment: () => undefined,
            RequestedResolveComment: () => undefined,
            RequestedDeliverThread: () => undefined,
            RequestedChangeDeliveryMode: () => undefined,
            HandledCommand: () => undefined,
          },
        }),
      )
  },
})
