import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CodeViewStack } from '../../components/diff-review/code-view-stack.ui'
import { DiffStyleProvider, diffStyleOf } from '../../components/diff-style-provider.ui'
import { artifactVersionDiffModel, EMPTY_IDS } from './ArtifactVersionDiff'

export const ArtifactVersionDiffProps = Schema.Struct({
  sourceLabel: Schema.String,
  sourceText: Schema.String,
  destinationLabel: Schema.String,
  destinationText: Schema.String,
  showFileHeader: Schema.optional(Schema.Boolean),
})

// The port of `ArtifactVersionDiff`: two versions of an artifact as a stack of one diff, read-only (no review, no comments).
// Draw it as `ArtifactVersionDiff(h, { props: { sourceLabel, sourceText, destinationLabel, destinationText } })`.
// `useDiffStyle()` is `diffStyleOf(h.reads.diffStyle)`: draw it under a `DiffStyleProvider` (`unified` without one).
// The React file stays, because the React tree gives its style through the React provider, which an Island cannot read.
export const ArtifactVersionDiff = Html.component({
  name: 'UiArtifactVersionDiff',
  props: ArtifactVersionDiffProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: { diffStyle: { owner: DiffStyleProvider, optional: true } },
}).make({
  init: ($) => $.set(null),
  update: {},
  view: (h) => {
    const props = h.props
    const model = artifactVersionDiffModel(props)
    return h.div
      .class('flex h-full min-h-0 flex-1')
      .attr('aria-label', `${props.sourceLabel} to ${props.destinationLabel} comparison`)
      .children(
        CodeViewStack(h, {
          props: {
            files: model.files,
            comparisons: model.comparisons,
            diffStyle: diffStyleOf(h.reads.diffStyle),
            reviewedIds: EMPTY_IDS,
            collapsedIds: EMPTY_IDS,
            reviewEnabled: false,
            showFileHeaders: props.showFileHeader ?? true,
          },
          onEmit: {
            MovedPointer: () => undefined,
            PointedTarget: () => undefined,
            ChangedPointerRange: () => undefined,
            RequestedPointerReviewAction: () => undefined,
            ChangedReviewed: () => undefined,
            ChangedCollapsed: () => undefined,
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
