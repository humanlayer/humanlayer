import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescriptionDiv,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { FolderArchive, TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const ForceArchiveConfirmDialogProps = Schema.Struct({ open: Schema.Boolean })

export const ForceArchiveConfirmDialogEvents = UiSchema.TaggedEnum({
	Confirmed: {},
	Cancelled: {},
	RequestedClose: {},
})

const ForceArchiveConfirmDialogMessage = UiSchema.TaggedEnum({
	ClickedConfirm: {},
	ClickedCancel: {},
	PressedConfirmShortcut: {},
	PressedEscape: {},
	RequestedCloseForceArchiveDialog: {},
})

const SCOPES = [HOTKEY_SCOPES.FORCE_ARCHIVE_DIALOG]

const dialogStyle = { width: 'min(90%, 32rem)', maxWidth: 'min(90%, 32rem)' }

const confirmShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘+Enter' : 'Ctrl+Enter'

// Pure one-time "Force Archive" confirmation dialog for admins archiving a task they don't own. The one-time
// acknowledgement is owned by the parent, which simply stops drawing this dialog after the first confirm.
// Draw it as `ForceArchiveConfirmDialog(h, { props: { open }, onEmit: { Confirmed, Cancelled, RequestedClose } })`.
export const ForceArchiveConfirmDialog = Html.component({
	name: 'ForceArchiveConfirmDialog',
	props: ForceArchiveConfirmDialogProps,
	model: Schema.Struct({}),
	message: ForceArchiveConfirmDialogMessage,
	events: ForceArchiveConfirmDialogEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedConfirm: ($) =>
			$.emit(ForceArchiveConfirmDialogEvents.Confirmed(), ForceArchiveConfirmDialogEvents.RequestedClose()),
		ClickedCancel: ($) =>
			$.emit(ForceArchiveConfirmDialogEvents.Cancelled(), ForceArchiveConfirmDialogEvents.RequestedClose()),
		PressedConfirmShortcut: ($) =>
			$.emit(ForceArchiveConfirmDialogEvents.Confirmed(), ForceArchiveConfirmDialogEvents.RequestedClose()),
		PressedEscape: ($) =>
			$.emit(ForceArchiveConfirmDialogEvents.Cancelled(), ForceArchiveConfirmDialogEvents.RequestedClose()),
		RequestedCloseForceArchiveDialog: ($) => $.emit(ForceArchiveConfirmDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.FORCE_ARCHIVE_DIALOG,
					rootScopeDisabled: true,
					componentName: 'ForceArchiveConfirmDialog',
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
				}).pipe(Stream.map(() => ForceArchiveConfirmDialogMessage.PressedConfirmShortcut())),
			),
		props.open &&
			Subscription.make(
				'escape',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => ForceArchiveConfirmDialogMessage.PressedEscape())),
			),
	],
	view: (h) =>
		Dialog(h, {
			props: { open: h.props.open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: ForceArchiveConfirmDialogMessage.RequestedCloseForceArchiveDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'overflow-hidden',
					style: dialogStyle,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, {
								class: 'flex items-center gap-2 text-destructive text-base font-bold',
							}).children(
								Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4' }),
								'Force Archive Task?',
							),
							DialogDescriptionDiv(h, dialog, { class: 'space-y-2' }).children(
								h.p.children(
									"As an admin, you can archive another user's task. This will archive the task and its sessions and they will no longer be visible to anyone in your organization.",
								),
							),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { variant: 'secondary' })
								.on('click', ForceArchiveConfirmDialogMessage.ClickedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.on('click', ForceArchiveConfirmDialogMessage.ClickedConfirm())
								.children(
									Icon(h, 'FolderArchive', FolderArchive, { class: 'h-3 w-3 mr-1' }),
									'Force Archive',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(confirmShortcut()),
								),
						),
					],
				}) ?? View.text(''),
		}),
})
