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
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const RenameTaskDialogProps = Schema.Struct({
	taskId: Schema.NullOr(Schema.String),
	currentName: Schema.String,
	isOpen: Schema.Boolean,
	// Renders a destructive warning under the title: an admin renaming another user's session.
	isAdminOverride: Schema.optional(Schema.Boolean),
})

// `onSave` and `onOpenChange(false)`: the dialog only ever asks to close.
export const RenameTaskDialogEvents = UiSchema.TaggedEnum({
	Saved: { taskId: Schema.String, name: Schema.String },
	RequestedClose: {},
})

export const RenameTaskDialogContentMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	RequestedSave: {},
	PressedSaveHotkey: {},
	RequestedClose: {},
})

const RENAME_HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.RENAME_TASK_DIALOG],
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	stopPropagation: true,
} as const

const NAME_INPUT_ID = 'rename-task-name'

const RenameTaskDialogContentDef = Html.component({
	name: 'RenameTaskDialogContent',
	props: RenameTaskDialogProps,
	model: Schema.Struct({ name: Schema.String }),
	message: RenameTaskDialogContentMessage,
	events: RenameTaskDialogEvents,
})

const canSaveOf = (input: { taskId: string | null; currentName: string; name: string }) => {
	const trimmedName = input.name.trim()
	return Boolean(input.taskId && trimmedName && trimmedName !== input.currentName.trim())
}

export const RenameTaskDialogContent = RenameTaskDialogContentDef.make({
	init: ({ props }) => ({ name: props.currentName }),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		RequestedSave: ($) => {
			const trimmedName = $.model.name.trim()
			const { taskId } = $.props
			if (taskId === null || taskId === '' || trimmedName === '') {
				return $.model
			}
			return $.emit(
				RenameTaskDialogEvents.Saved({ taskId, name: trimmedName }),
				RenameTaskDialogEvents.RequestedClose(),
			)
		},
		PressedSaveHotkey: ($) => {
			const trimmedName = $.model.name.trim()
			const { taskId } = $.props
			if (!canSaveOf({ taskId, currentName: $.props.currentName, name: $.model.name }) || taskId === null) {
				return $.model
			}
			return $.emit(
				RenameTaskDialogEvents.Saved({ taskId, name: trimmedName }),
				RenameTaskDialogEvents.RequestedClose(),
			)
		},
		RequestedClose: ($) => $.emit(RenameTaskDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		props.isOpen &&
			Subscription.make(
				'rename-task-save-hotkey',
				hotkeyStream('mod+enter', RENAME_HOTKEY_OPTIONS).pipe(
					Stream.map(() => RenameTaskDialogContentMessage.PressedSaveHotkey()),
				),
			),
		props.isOpen &&
			Subscription.make(
				'rename-task-escape-hotkey',
				hotkeyStream('escape', RENAME_HOTKEY_OPTIONS).pipe(
					Stream.map(() => RenameTaskDialogContentMessage.RequestedClose()),
				),
			),
		props.isOpen &&
			Subscription.make(
				'rename-task-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.RENAME_TASK_DIALOG,
					rootScopeDisabled: true,
					componentName: 'RenameTaskDialog',
				}),
			),
	],
	view: (h, model) => {
		const canSave = canSaveOf({ taskId: h.props.taskId, currentName: h.props.currentName, name: model.name })
		return Dialog(h, {
			props: { open: h.props.isOpen },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => RenameTaskDialogContentMessage.RequestedClose(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children('Rename task'),
							h.props.isAdminOverride &&
								DialogDescription(h, dialog, { class: 'text-destructive' }).children(
									"As an admin, you can rename another user's session.",
								),
						),
						h.div.class('space-y-2').children(
							Label(h).attr('for', NAME_INPUT_ID).children('Task name'),
							Input(h)
								.attr('id', NAME_INPUT_ID)
								.value(model.name)
								.on('input', ({ value }) => RenameTaskDialogContentMessage.UpdatedName({ value }))
								.on('keydown', ({ key }) =>
									key === 'Enter' ? RenameTaskDialogContentMessage.RequestedSave() : undefined,
								),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { type: 'button', variant: 'secondary' })
								.on('click', RenameTaskDialogContentMessage.RequestedClose())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { type: 'button' })
								.disabled(!canSave)
								.on('click', RenameTaskDialogContentMessage.RequestedSave())
								.children(
									'Save',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										typeof navigator !== 'undefined' && navigator.platform.includes('Mac')
											? '⌘+ENTER'
											: 'Ctrl+ENTER',
									),
								),
						),
					],
				}) ?? h.text(''),
		})
	},
})

const RenameTaskDialogMessage = UiSchema.TaggedEnum({
	SavedRename: { taskId: Schema.String, name: Schema.String },
	RequestedCloseRename: {},
})

// The name is the dialog's own state: the content is keyed on what it was opened for, so it starts over from `currentName` as the React dialog did.
export const RenameTaskDialog = Html.component({
	name: 'RenameTaskDialog',
	props: RenameTaskDialogProps,
	model: Schema.Struct({}),
	message: RenameTaskDialogMessage,
	events: RenameTaskDialogEvents,
}).make({
	init: () => ({}),
	update: {
		SavedRename: ($, { taskId, name }) => $.emit(RenameTaskDialogEvents.Saved({ taskId, name })),
		RequestedCloseRename: ($) => $.emit(RenameTaskDialogEvents.RequestedClose()),
	},
	view: (h) => {
		const { taskId, currentName, isOpen, isAdminOverride } = h.props
		return RenameTaskDialogContent(h, {
			key: `${taskId ?? 'none'}:${currentName}:${isOpen ? 'open' : 'closed'}`,
			props: { taskId, currentName, isOpen, isAdminOverride },
			onEmit: {
				Saved: ({ taskId: savedTaskId, name }) =>
					RenameTaskDialogMessage.SavedRename({ taskId: savedTaskId, name }),
				RequestedClose: () => RenameTaskDialogMessage.RequestedCloseRename(),
			},
		})
	},
})
