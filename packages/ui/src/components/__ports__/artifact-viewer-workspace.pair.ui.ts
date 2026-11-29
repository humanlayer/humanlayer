import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactViewerWorkspace } from '../../artifact-viewer-v2/layout/ArtifactViewerWorkspace.ui'

export const ArtifactViewerWorkspaceVariant = Schema.Literals(['document', 'outline', 'rail', 'both'])

export const ArtifactViewerWorkspaceDemo = Html.component({
  name: 'ArtifactViewerWorkspaceDemo',
  props: Schema.Struct({ variant: ArtifactViewerWorkspaceVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { variant } = h.props
    const hasOutline = variant === 'outline' || variant === 'both'
    const hasRail = variant === 'rail' || variant === 'both'
    return h.div.class('h-64 w-[900px] border').children(
      ArtifactViewerWorkspace(h, {
        props: { hasOutline, hasRail, layoutId: `pair-${variant}` },
        onEmit: { Settled: () => undefined },
        slots: {
          outline: hasOutline ? h.nav.class('p-2 text-sm').children('Outline') : undefined,
          document: h.article.class('p-4').children('Document body'),
          rail: hasRail ? h.aside.class('p-2 text-sm').children('Review rail') : undefined,
        },
      }),
    )
  },
})
