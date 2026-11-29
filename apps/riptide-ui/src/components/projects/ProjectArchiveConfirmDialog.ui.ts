import { Subscription, UiSchema } from '@effect/ui'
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
import { Archive } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const ProjectArchiveConfirmDialogProps = Schema.Struct({
	projectName: Schema.String,
	pending: Schema.Boolean,
})

const ProjectArchiveConfirmDialogMessage = UiSchema.TaggedEnum({
	ClickedConfirm: {},
	ClickedCancel: {},
	PressedConfirmHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
})

export const ProjectArchiveConfirmDialogEvents = UiSchema.TaggedEnum({
	Confirmed: {},
	Cancelled: {},
})

const isMac = () => typeof navigator !== 'undefined' && navigator.platform.includes('Mac')

export const ProjectArchiveConfirmDialog = Html.component({
	name: 'ProjectArchiveConfirmDialog',
	props: ProjectArchiveConfirmDialogProps,
	model: Schema.Struct({}),
	message: ProjectArchiveConfirmDialogMessage,
	events: ProjectArchiveConfirmDialogEvents,
}).make({
	init: () => ({}),
	// Confirm and cancel do nothing while the archive is pending, as the React handlers did.
	update: {
		ClickedConfirm: ($) => ($.props.pending ? $.model : $.emit(ProjectArchiveConfirmDialogEvents.Confirmed())),
		PressedConfirmHotkey: ($) =>
			$.props.pending ? $.model : $.emit(ProjectArchiveConfirmDialogEvents.Confirmed()),
		ClickedCancel: ($) => ($.props.pending ? $.model : $.emit(ProjectArchiveConfirmDialogEvents.Cancelled())),
		PressedEscapeHotkey: ($) => ($.props.pending ? $.model : $.emit(ProjectArchiveConfirmDialogEvents.Cancelled())),
		RequestedCloseDialog: ($) =>
			$.props.pending ? $.model : $.emit(ProjectArchiveConfirmDialogEvents.Cancelled()),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'scope',
			hotkeyScopeStream({
				scope: HOTKEY_SCOPES.PROJECT_ARCHIVE_DIALOG,
				rootScopeDisabled: true,
				componentName: 'ProjectArchiveConfirmDialog',
			}),
		),
		!props.pending &&
			Subscription.make(
				'hotkey:confirm',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.PROJECT_ARCHIVE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => ProjectArchiveConfirmDialogMessage.PressedConfirmHotkey())),
			),
		!props.pending &&
			Subscription.make(
				'hotkey:escape',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.PROJECT_ARCHIVE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => ProjectArchiveConfirmDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h) => {
		const { projectName, pending } = h.props
		return Dialog(h, {
			props: { open: true },
			onEmit: {
				// Radix's onEscapeKeyDown and onPointerDownOutside were prevented: only the close button closes the dialog.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: ProjectArchiveConfirmDialogMessage.RequestedCloseDialog(),
				RequestedOpen: () => undefined,
			},
			view: (dialog) =>
				// The dialog is always open, so the content is always drawn; the fallback only satisfies the closure's type.
				DialogContent(h, dialog, {
					class: 'overflow-hidden',
					style: { width: 'min(90%, 32rem)', maxWidth: 'min(90%, 32rem)' },
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, {
								class: 'flex items-center gap-2 text-destructive text-base font-bold',
							}).children(Icon(h, 'Archive', Archive, { class: 'h-4 w-4' }), 'Archive project?'),
							DialogDescription(h, dialog).children(
								'This removes ',
								h.strong.class('text-foreground').children(projectName),
								' from available projects. Existing workspaces are not deleted.',
							),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { variant: 'secondary' })
								.disabled(pending)
								.on('click', () => ProjectArchiveConfirmDialogMessage.ClickedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.disabled(pending)
								.on('click', () => ProjectArchiveConfirmDialogMessage.ClickedConfirm())
								.children(
									Icon(h, 'Archive', Archive, { class: 'size-3.5' }),
									pending ? 'Archiving…' : 'Archive',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										isMac() ? '⌘+Enter' : 'Ctrl+Enter',
									),
								),
						),
					],
				}) ?? h.div,
		})
	},
})
