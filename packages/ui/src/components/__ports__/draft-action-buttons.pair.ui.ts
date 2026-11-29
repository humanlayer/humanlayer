import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CodingAgentEffectSchema } from '@humanlayer/schemas/coding-agent'
import { Schema } from 'effect'

import { PERMISSION_MODES } from '../../constants/permission-modes'
import { DraftActionButtons } from '../draft-action-buttons.ui'

const DemoMessage = UiSchema.TaggedEnum({
  ClickedToggleBypass: {},
  PickedMode: { mode: Schema.Literals(['default', 'accept_edits', 'auto']) },
})

// The view function needs a parent for its messages. They change nothing, as the React stories' `noop` callbacks do.
export const DraftActionButtonsPairDemo = Html.component({
  name: 'DraftActionButtonsPairDemo',
  props: Schema.Struct({
    bypassEnabled: Schema.Boolean,
    permissionsMode: Schema.Literals(PERMISSION_MODES),
    codingAgent: Schema.optional(CodingAgentEffectSchema),
  }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedToggleBypass: ($) => $.model,
    PickedMode: ($) => $.model,
  },
  view: (h) =>
    DraftActionButtons(h, {
      bypassEnabled: h.props.bypassEnabled,
      onToggleBypass: DemoMessage.ClickedToggleBypass(),
      permissionsMode: h.props.permissionsMode,
      onPermissionModeChange: (mode) => DemoMessage.PickedMode({ mode }),
      codingAgent: h.props.codingAgent,
    }),
})
