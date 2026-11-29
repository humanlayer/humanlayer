import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactFullscreenModal } from '../artifact-fullscreen-modal.ui'

export const ARTIFACT_PAIR_IMAGE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><rect width='640' height='360' fill='%236366f1'/><circle cx='320' cy='180' r='90' fill='white'/></svg>"

export const ARTIFACT_PAIR_HTML =
  "data:text/html;charset=utf-8,<body style='font-family:sans-serif;background:%23fef3c7'><h1>Artifact preview</h1><p>Rendered in an iframe.</p></body>"

const ArtifactMessage = UiSchema.TaggedEnum({ RequestedChangeOpenArtifactModal: { open: Schema.Boolean } })

export const ArtifactFullscreenModalPairDemo = Html.component({
  name: 'ArtifactFullscreenModalPairDemo',
  props: Schema.Struct({
    fileName: Schema.String,
    url: Schema.String,
    htmlSandbox: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: ArtifactMessage,
}).make({
  init: () => ({ open: true }),
  update: { RequestedChangeOpenArtifactModal: ($, { open }) => $.evolve({ open }) },
  view: (h, model) =>
    ArtifactFullscreenModal(h, {
      open: model.open,
      onOpenChange: (open) => ArtifactMessage.RequestedChangeOpenArtifactModal({ open }),
      fileName: h.props.fileName,
      url: h.props.url,
      htmlSandbox: h.props.htmlSandbox,
    }),
})
