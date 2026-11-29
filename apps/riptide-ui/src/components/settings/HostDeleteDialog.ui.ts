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
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Trash2, TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const SHADOW_SCOPES = [HOTKEY_SCOPES.SETTINGS, HOTKEY_SCOPES.ROOT] as const

export const HostDeleteDialogProps = Schema.Struct({
	open: Schema.Boolean,
	displayName: Schema.String,
	isPending: Schema.Boolean,
	/** Handles mutation errors at the settings surface. */
	onConfirm: opaque<() => Promise<void>>(),
})

// `Confirmed` is reported once `onConfirm` resolved; a rejection keeps the dialog open.
export const HostDeleteDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Confirmed: {},
})

export const HostDeleteDialogMessage = UiSchema.TaggedEnum({
	ClickedCancel: {},
	ClickedConfirm: {},
	PressedConfirmHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
	SucceededConfirmDelete: {},
	FailedConfirmDelete: {},
})

export const ConfirmDelete = Command.make(
	'app/settings/ConfirmHostDelete',
	{ args: { confirm: opaque<() => Promise<void>>() } },
	({ confirm }) =>
		Effect.tryPromise(() => confirm()).pipe(
			Effect.match({
				onSuccess: () => HostDeleteDialogMessage.SucceededConfirmDelete(),
				onFailure: () => HostDeleteDialogMessage.FailedConfirmDelete(),
			}),
		),
)

const HostDeleteDialogDef = Html.component({
	name: 'HostDeleteDialog',
	props: HostDeleteDialogProps,
	model: Schema.Struct({ confirming: Schema.Boolean }),
	message: HostDeleteDialogMessage,
	events: HostDeleteDialogEvents,
})

// The model flips before the next message runs, which is what the React ref guarded.
const changeOpen = HostDeleteDialogDef.update(($) =>
	!$.props.isPending && !$.model.confirming ? $.emit(HostDeleteDialogEvents.RequestedClose()) : $.model,
)

const confirm = HostDeleteDialogDef.update(($) =>
	!$.props.open || $.props.isPending || $.model.confirming
		? $.model
		: $.evolve({ confirming: true }).run(ConfirmDelete.make({ confirm: $.props.onConfirm })),
)

const finished = HostDeleteDialogDef.update(($) => $.evolve({ confirming: false }))

const succeeded = HostDeleteDialogDef.update(($) =>
	$.evolve({ confirming: false }).emit(HostDeleteDialogEvents.Confirmed()),
)

export const HostDeleteDialog = HostDeleteDialogDef.make({
	init: () => ({ confirming: false }),
	update: {
		ClickedCancel: changeOpen,
		ClickedConfirm: confirm,
		PressedConfirmHotkey: ($) => ($.props.isPending || $.model.confirming ? $.model : $.combine(confirm)),
		PressedEscapeHotkey: changeOpen,
		RequestedCloseDialog: changeOpen,
		SucceededConfirmDelete: succeeded,
		FailedConfirmDelete: finished,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.HOST_DELETE_DIALOG,
					rootScopeDisabled: true,
					shadowScopes: SHADOW_SCOPES,
					componentName: 'HostDeleteDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'confirm-hotkey',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.HOST_DELETE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => HostDeleteDialogMessage.PressedConfirmHotkey())),
			),
		props.open &&
			Subscription.make(
				'escape-hotkey',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.HOST_DELETE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => HostDeleteDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h, model) => {
		const { open, displayName, isPending } = h.props
		const pending = isPending || model.confirming
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: the Escape hotkey and the buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'close-press' ? HostDeleteDialogMessage.RequestedCloseDialog() : undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					showCloseButton: !pending,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-destructive' }).children(
								Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-4' }),
								'Delete host?',
							),
							DialogDescription(h, dialog).children(
								h.span.class('font-medium text-foreground').children(displayName),
								' and its custom name are removed. Existing sessions are kept. It comes back if its daemon starts again, but its custom name cannot be restored.',
							),
						),
						DialogFooter(h).children(
							Button(h, { variant: 'secondary' })
								.on('click', HostDeleteDialogMessage.ClickedCancel())
								.disabled(pending)
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.on('click', HostDeleteDialogMessage.ClickedConfirm())
								.disabled(pending)
								.children(
									Icon(h, 'Trash2', Trash2, { class: 'size-3.5' }),
									pending ? 'Deleting…' : 'Delete host',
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
