import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CodeViewStack, type CodeViewStackComparison, type CodeViewStackFile } from '../../components/diff-review/code-view-stack.ui'
import { DiffStyleProvider, diffStyleOf } from '../../components/diff-style-provider.ui'
import { getComparisonDiff, getDiffLineCounts } from '../../lib/diff-review/build-code-view-items'

const ArtifactVersionDiffPropsSchema = Schema.Struct({
  sourceLabel: Schema.String,
  sourceText: Schema.String,
  destinationLabel: Schema.String,
  destinationText: Schema.String,
  showFileHeader: Schema.optional(Schema.Boolean),
})

export interface ArtifactVersionDiffProps {
  sourceLabel: string
  sourceText: string
  destinationLabel: string
  destinationText: string
  showFileHeader?: boolean
}

const FILE_ID = 'artifact-version-comparison'
export const EMPTY_IDS: ReadonlySet<string> = new Set<string>()

// Artifact bodies carry no stable content ID, so the comparison is built uncached.
function artifactComparison({
  sourceLabel,
  sourceText,
  destinationLabel,
  destinationText,
}: ArtifactVersionDiffProps): CodeViewStackComparison {
  return {
    fileId: FILE_ID,
    oldFile: { name: sourceLabel, contents: sourceText },
    newFile: { name: destinationLabel, contents: destinationText },
  }
}

export function getArtifactVersionDiffLineCounts(props: ArtifactVersionDiffProps) {
  const fileDiff = getComparisonDiff(artifactComparison(props))
  return fileDiff ? getDiffLineCounts(fileDiff) : { additions: 0, deletions: 0 }
}

export function artifactVersionDiffModel(props: ArtifactVersionDiffProps) {
  const comparison = artifactComparison(props)
  const fileDiff = getComparisonDiff(comparison)
  const { additions, deletions } = fileDiff ? getDiffLineCounts(fileDiff) : { additions: 0, deletions: 0 }
  const file: CodeViewStackFile = {
    id: FILE_ID,
    repoId: '',
    path: `${props.sourceLabel} -> ${props.destinationLabel}`,
    changeType: 'modified',
    additions,
    deletions,
    binary: false,
    generated: false,
  }
  return { files: [file], comparisons: [comparison] }
}

// The port of `ArtifactVersionDiff`: two versions of an artifact as a stack of one diff, read-only (no review, no comments).
// Draw it as `ArtifactVersionDiff(h, { props: { sourceLabel, sourceText, destinationLabel, destinationText } })`.
// `useDiffStyle()` is `diffStyleOf(h.reads.diffStyle)`: draw it under a `DiffStyleProvider` (`unified` without one).
export const ArtifactVersionDiff = Html.component({
  name: 'UiArtifactVersionDiff',
  props: ArtifactVersionDiffPropsSchema,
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
