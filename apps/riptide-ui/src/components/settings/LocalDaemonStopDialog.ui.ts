import { Command, Subscription, UiSchema, View } from '@effect/ui'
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
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const SHADOW_SCOPES = [HOTKEY_SCOPES.SETTINGS, HOTKEY_SCOPES.ROOT] as const

export const LocalDaemonStopDialogProps = Schema.Struct({
	open: Schema.Boolean,
	/** Resolves once the stop attempt finishes; the settings row reports a failure. */
	onConfirm: opaque<() => Promise<void>>(),
})

export const LocalDaemonStopDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
})

export const LocalDaemonStopDialogMessage = UiSchema.TaggedEnum({
	ClickedCancel: {},
	ClickedConfirm: {},
	PressedConfirmHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
	SucceededConfirmStop: {},
	FailedConfirmStop: {},
})

export const ConfirmStop = Command.make(
	'app/settings/ConfirmLocalDaemonStop',
	{ args: { confirm: opaque<() => Promise<void>>() } },
	({ confirm }) =>
		Effect.tryPromise(() => confirm()).pipe(
			Effect.match({
				onSuccess: () => LocalDaemonStopDialogMessage.SucceededConfirmStop(),
				onFailure: () => LocalDaemonStopDialogMessage.FailedConfirmStop(),
			}),
		),
)

const LocalDaemonStopDialogDef = Html.component({
	name: 'LocalDaemonStopDialog',
	props: LocalDaemonStopDialogProps,
	model: Schema.Struct({ pending: Schema.Boolean }),
	message: LocalDaemonStopDialogMessage,
	events: LocalDaemonStopDialogEvents,
})

// The model flips before the next message runs, which is what the React ref guarded.
const changeOpen = LocalDaemonStopDialogDef.update(($) =>
	$.model.pending ? $.model : $.emit(LocalDaemonStopDialogEvents.RequestedClose()),
)

const confirm = LocalDaemonStopDialogDef.update(($) =>
	!$.props.open || $.model.pending
		? $.model
		: $.evolve({ pending: true }).run(ConfirmStop.make({ confirm: $.props.onConfirm })),
)

const finished = LocalDaemonStopDialogDef.update(($) => $.evolve({ pending: false }))

export const LocalDaemonStopDialog = LocalDaemonStopDialogDef.make({
	init: () => ({ pending: false }),
	update: {
		ClickedCancel: changeOpen,
		ClickedConfirm: confirm,
		PressedConfirmHotkey: confirm,
		PressedEscapeHotkey: changeOpen,
		RequestedCloseDialog: changeOpen,
		SucceededConfirmStop: finished,
		FailedConfirmStop: finished,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.LOCAL_DAEMON_STOP_DIALOG,
					rootScopeDisabled: true,
					shadowScopes: SHADOW_SCOPES,
					componentName: 'LocalDaemonStopDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm-hotkey',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.LOCAL_DAEMON_STOP_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => LocalDaemonStopDialogMessage.PressedConfirmHotkey())),
			),
		props.open &&
			Subscription.make(
				'escape-hotkey',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.LOCAL_DAEMON_STOP_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => LocalDaemonStopDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h, { pending }) =>
		Dialog(h, {
			props: { open: h.props.open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: the Escape hotkey and the buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'close-press' ? LocalDaemonStopDialogMessage.RequestedCloseDialog() : undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					showCloseButton: !pending,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children('Stop the local daemon?'),
							DialogDescription(h, dialog).children(
								'This interrupts sessions on this device. Your tasks and session history stay saved. You need an online host to run sessions.',
							),
						),
						DialogFooter(h).children(
							Button(h, { variant: 'secondary' })
								.on('click', LocalDaemonStopDialogMessage.ClickedCancel())
								.disabled(pending)
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.on('click', LocalDaemonStopDialogMessage.ClickedConfirm())
								.disabled(pending)
								.children(
									pending ? 'Stopping…' : 'Stop daemon',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										navigator.platform.toLowerCase().includes('mac') ? '⌘+Enter' : 'Ctrl+Enter',
									),
								),
						),
					],
				}) ?? View.text(''),
		}),
})
