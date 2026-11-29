import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { PhaseTipBanner } from '../phase-tip-banner.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedDontShowAgain: {} })

// The view function needs a parent for its message. It changes nothing, as the React stories' `fn()` callback does.
export const PhaseTipBannerPairDemo = Html.component({
  name: 'PhaseTipBannerPairDemo',
  props: Schema.Struct({ phase: Schema.String, dismissible: Schema.Boolean }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedDontShowAgain: ($) => $.model,
  },
  view: (h) =>
    PhaseTipBanner(h, {
      phase: h.props.phase,
      onDontShowAgain: h.props.dismissible ? DemoMessage.ClickedDontShowAgain() : undefined,
    }) ?? h.text(''),
})
