import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formatRunningSessions } from '@/lib/host-stats'

export const HostUpdateConfirmDialogProps = Schema.Struct({
	open: Schema.Boolean,
	targetDaemonVersion: Schema.String,
	activeSessionCount: Schema.Number,
	oldSelfUpdater: Schema.Boolean,
})

// Confirming asks to close first (`onOpenChange(false)`), then confirms (`onConfirm()`).
export const HostUpdateConfirmDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Confirmed: {},
})

export const HostUpdateConfirmDialogMessage = UiSchema.TaggedEnum({
	ClickedCancel: {},
	ClickedUpdate: {},
	PressedConfirmHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
})

const SCOPES = [HOTKEY_SCOPES.HOST_UPDATE_CONFIRM_DIALOG]

const HostUpdateConfirmDialogDef = Html.component({
	name: 'HostUpdateConfirmDialog',
	props: HostUpdateConfirmDialogProps,
	model: Schema.Struct({}),
	message: HostUpdateConfirmDialogMessage,
	events: HostUpdateConfirmDialogEvents,
})

const close = HostUpdateConfirmDialogDef.update(($) => $.emit(HostUpdateConfirmDialogEvents.RequestedClose()))

const confirm = HostUpdateConfirmDialogDef.update(($) =>
	$.emit(HostUpdateConfirmDialogEvents.RequestedClose(), HostUpdateConfirmDialogEvents.Confirmed()),
)

// `HostUpdateConfirmDialog(h, { props: { open, targetDaemonVersion, activeSessionCount, oldSelfUpdater }, onEmit: { RequestedClose: () => msg, Confirmed: () => msg } })`.
export const HostUpdateConfirmDialog = HostUpdateConfirmDialogDef.make({
	init: ($) => $.set({}),
	update: {
		ClickedCancel: close,
		ClickedUpdate: confirm,
		PressedConfirmHotkey: confirm,
		PressedEscapeHotkey: close,
		RequestedCloseDialog: close,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.HOST_UPDATE_CONFIRM_DIALOG,
					rootScopeDisabled: true,
					componentName: 'HostUpdateConfirmDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm-hotkey',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => HostUpdateConfirmDialogMessage.PressedConfirmHotkey())),
			),
		props.open &&
			Subscription.make(
				'escape-hotkey',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => HostUpdateConfirmDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h) => {
		const { open, targetDaemonVersion, activeSessionCount, oldSelfUpdater } = h.props
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: the Escape hotkey and the buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: HostUpdateConfirmDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-destructive' }).children(
								Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-4' }),
								'Update daemon?',
							),
							DialogDescription(h, dialog).children(
								`The daemon restarts to install ${targetDaemonVersion}.${
									activeSessionCount > 0
										? ` This stops ${formatRunningSessions(activeSessionCount)} on this host.`
										: ''
								}`,
							),
							oldSelfUpdater &&
								DialogDescription(h, dialog).children(
									'If the host still shows offline, restart the daemon manually.',
								),
						),
						DialogFooter(h).children(
							Button(h, { variant: 'secondary' })
								.on('click', HostUpdateConfirmDialogMessage.ClickedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.on('click', HostUpdateConfirmDialogMessage.ClickedUpdate())
								.children(
									'Update',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										navigator.platform.toLowerCase().includes('mac') ? '⌘+Enter' : 'Ctrl+Enter',
									),
								),
						),
					],
				}) ?? View.text(''),
		})
	},
})
