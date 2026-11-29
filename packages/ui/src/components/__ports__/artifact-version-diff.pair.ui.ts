import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactVersionDiff } from '../../artifact-viewer-v2/diff/ArtifactVersionDiff.ui'
import { DiffStyleProvider } from '../diff-style-provider.ui'

export const ArtifactVersionDiffDemo = Html.component({
  name: 'ArtifactVersionDiffDemo',
  props: Schema.Struct({
    diffStyle: Schema.Literals(['unified', 'split']),
    sourceLabel: Schema.String,
    sourceText: Schema.String,
    destinationLabel: Schema.String,
    destinationText: Schema.String,
    showFileHeader: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    DiffStyleProvider(h, {
      props: { diffStyle: h.props.diffStyle },
      onEmit: { RequestedDiffStyle: () => undefined },
      view: () =>
        h.div
          .class('h-[28rem] min-h-0 overflow-hidden border border-border bg-background')
          .children(ArtifactVersionDiff(h, { props: { ...h.props } })),
    }),
})
