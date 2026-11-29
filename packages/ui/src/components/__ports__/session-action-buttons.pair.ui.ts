import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SessionActionButtons } from '../session-action-buttons.ui'

const DemoMessage = UiSchema.TaggedEnum({
  ToggledBypass: {},
  PickedPermissionMode: {},
  ToggledAutoAdvance: {},
  ForkedSession: {},
  ToggledArchive: {},
})

// The view function needs a parent to hold the messages its buttons send; the demo does nothing with them, as the story's callbacks did.
export const SessionActionButtonsDemo = Html.component({
  name: 'SessionActionButtonsDemo',
  props: Schema.Struct({
    permissionsMode: Schema.Literals(['default', 'accept_edits', 'auto', 'bypass']),
    codingAgent: Schema.optional(Schema.Literals(['claude', 'codelayer'])),
    bypassEnabled: Schema.optional(Schema.Boolean),
    showAutoAdvance: Schema.optional(Schema.Boolean),
    autoAdvanceEnabled: Schema.optional(Schema.Boolean),
    showFork: Schema.optional(Schema.Boolean),
    forkDisabled: Schema.optional(Schema.Boolean),
    isArchived: Schema.optional(Schema.Boolean),
    sessionStatus: Schema.optional(Schema.String),
    promptControlsDisabled: Schema.optional(Schema.Boolean),
    showOwnerControls: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: DemoMessage,
}).make({
  init: () => ({}),
  update: {
    ToggledBypass: ($) => $.model,
    PickedPermissionMode: ($) => $.model,
    ToggledAutoAdvance: ($) => $.model,
    ForkedSession: ($) => $.model,
    ToggledArchive: ($) => $.model,
  },
  view: (h) =>
    SessionActionButtons(h, {
      bypassEnabled: h.props.bypassEnabled ?? false,
      onToggleBypass: DemoMessage.ToggledBypass(),
      permissionsMode: h.props.permissionsMode,
      onPermissionModeChange: () => DemoMessage.PickedPermissionMode(),
      codingAgent: h.props.codingAgent,
      showAutoAdvance: h.props.showAutoAdvance,
      autoAdvanceEnabled: h.props.autoAdvanceEnabled,
      autoAdvanceNextStepName: 'plan',
      onToggleAutoAdvance: DemoMessage.ToggledAutoAdvance(),
      showFork: h.props.showFork,
      onFork: DemoMessage.ForkedSession(),
      forkDisabled: h.props.forkDisabled,
      isArchived: h.props.isArchived ?? false,
      sessionStatus: h.props.sessionStatus ?? 'ready_for_input',
      onToggleArchive: DemoMessage.ToggledArchive(),
      promptControlsDisabled: h.props.promptControlsDisabled,
      showOwnerControls: h.props.showOwnerControls,
    }),
})
