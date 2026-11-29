import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import { FastModeWarningDialogPure } from './FastModeWarningDialogPure.ui'

export const FastModeWarningDialogProps = Schema.Struct({ open: Schema.Boolean })

export const FastModeWarningDialogEvents = UiSchema.TaggedEnum({
	RequestedOpenChange: { open: Schema.Boolean },
	Confirmed: { dontAskAgain: Schema.Boolean },
})

const FastModeWarningDialogMessage = UiSchema.TaggedEnum({
	ChangedDontAskAgain: { checked: Schema.Boolean },
	RequestedOpenChangeDialog: { open: Schema.Boolean },
	ClickedConfirm: {},
	PressedConfirmShortcut: {},
	PressedEscape: {},
})

const SCOPES = [HOTKEY_SCOPES.FAST_MODE_WARNING_DIALOG]

// The pure dialog with its own hotkey scope: mod+enter confirms, escape cancels. `dontAskAgain` lives here and is reset
// by the shortcuts; the pure dialog's own buttons and close leave it as the React wiring did.
// Draw it as `FastModeWarningDialog(h, { props: { open }, onEmit: { RequestedOpenChange, Confirmed } })`.
export const FastModeWarningDialog = Html.component({
	name: 'FastModeWarningDialog',
	props: FastModeWarningDialogProps,
	model: Schema.Struct({ dontAskAgain: Schema.Boolean }),
	message: FastModeWarningDialogMessage,
	events: FastModeWarningDialogEvents,
}).make({
	init: () => ({ dontAskAgain: false }),
	update: {
		ChangedDontAskAgain: ($, { checked }) => $.evolve({ dontAskAgain: checked }),
		RequestedOpenChangeDialog: ($, { open }) => $.emit(FastModeWarningDialogEvents.RequestedOpenChange({ open })),
		// The pure dialog's confirm button: confirm, then close.
		ClickedConfirm: ($) =>
			$.emit(
				FastModeWarningDialogEvents.Confirmed({ dontAskAgain: $.model.dontAskAgain }),
				FastModeWarningDialogEvents.RequestedOpenChange({ open: false }),
			),
		PressedConfirmShortcut: ($) =>
			$.evolve({ dontAskAgain: false }).emit(
				FastModeWarningDialogEvents.Confirmed({ dontAskAgain: $.model.dontAskAgain }),
				FastModeWarningDialogEvents.RequestedOpenChange({ open: false }),
			),
		PressedEscape: ($) =>
			$.evolve({ dontAskAgain: false }).emit(FastModeWarningDialogEvents.RequestedOpenChange({ open: false })),
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.FAST_MODE_WARNING_DIALOG,
					rootScopeDisabled: true,
					componentName: 'FastModeWarningDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => FastModeWarningDialogMessage.PressedConfirmShortcut())),
			),
		props.open &&
			Subscription.make(
				'escape',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => FastModeWarningDialogMessage.PressedEscape())),
			),
	],
	view: (h, model) =>
		FastModeWarningDialogPure(h, {
			open: h.props.open,
			dontAskAgain: model.dontAskAgain,
			onOpenChange: (open) => FastModeWarningDialogMessage.RequestedOpenChangeDialog({ open }),
			onConfirm: () => FastModeWarningDialogMessage.ClickedConfirm(),
			onDontAskAgainChange: (checked) => FastModeWarningDialogMessage.ChangedDontAskAgain({ checked }),
		}),
})
