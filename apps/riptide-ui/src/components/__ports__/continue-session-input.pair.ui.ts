import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ContinueSessionInputPure, ContinueSessionInputPureProps } from '../ContinueSessionInput.ui'

// The port as the pair story draws it: the composer with its events ignored and an empty icon-row slot.
export const ContinueSessionInputDemo = Html.component({
	name: 'ContinueSessionInputDemo',
	props: ContinueSessionInputPureProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ContinueSessionInputPure(h, {
			props: h.props,
			onEmit: {
				RequestedSubmit: () => undefined,
				RequestedInterrupt: () => undefined,
				RequestedQueue: () => undefined,
				ChangedForkContent: () => undefined,
				Focused: () => undefined,
				Blurred: () => undefined,
				RequestedToggleBypass: () => undefined,
				PickedPermissionMode: () => undefined,
				RequestedToggleAutoAdvance: () => undefined,
				RequestedToggleArchive: () => undefined,
				RequestedFork: () => undefined,
				RequestedChangeModelSelectorOpen: () => undefined,
				RequestedLaunchDaemon: () => undefined,
				RequestedCancelDeny: () => undefined,
				RequestedSubmitDeny: () => undefined,
				ChangedDenyContentText: () => undefined,
				RequestedIterateInNewSession: () => undefined,
				ChangedArchiveOnFork: () => undefined,
				RequestedForkConfirm: () => undefined,
				RequestedForkCancel: () => undefined,
				RequestedUploadFiles: () => undefined,
				RequestedUpdateModel: () => undefined,
				RequestedUpdateEffort: () => undefined,
				RequestedUpdateFastMode: () => undefined,
				RequestedHandoff: () => undefined,
			},
			slots: { multiplayerPromptingControl: [] },
		}),
})
