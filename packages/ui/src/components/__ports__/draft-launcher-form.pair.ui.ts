import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DraftLauncherForm, DraftLauncherFormProps } from '../draft-launcher-form.ui'

// The form's parent: it draws it and ignores what it asks for, as the React stories' `noop` callbacks do.
export const DraftLauncherFormPairDemo = Html.component({
  name: 'DraftLauncherFormPairDemo',
  props: DraftLauncherFormProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    DraftLauncherForm(h, {
      props: h.props,
      onEmit: {
        RequestedTitle: () => undefined,
        RequestedWorkingDir: () => undefined,
        RequestedContent: () => undefined,
        PickedModel: () => undefined,
        PickedAgentOption: () => undefined,
        RequestedOpenModelSelector: () => undefined,
        RequestedCloseModelSelector: () => undefined,
        PickedEffort: () => undefined,
        RequestedOpenEffortSelector: () => undefined,
        RequestedCloseEffortSelector: () => undefined,
        ToggledFastMode: () => undefined,
        ToggledBypass: () => undefined,
        PickedPermissionMode: () => undefined,
        RequestedSubmit: () => undefined,
        RequestedDiscard: () => undefined,
        PastedFiles: () => undefined,
        DroppedFiles: () => undefined,
        ToggledUpdateTaskDir: () => undefined,
        CreatedEditor: () => undefined,
      },
      slots: { workingDirectoryDescription: h.text('Planned directory from the ticket') },
    }),
})
