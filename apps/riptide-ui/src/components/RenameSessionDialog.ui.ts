import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const RenameSessionDialogProps = Schema.Struct({
	sessionId: Schema.NullOr(Schema.String),
	currentName: Schema.String,
	isOpen: Schema.Boolean,
})

// `onSave` and `onOpenChange(false)`: the dialog only ever asks to close.
export const RenameSessionDialogEvents = UiSchema.TaggedEnum({
	Saved: { sessionId: Schema.String, name: Schema.String },
	RequestedClose: {},
})

export const RenameSessionDialogContentMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	RequestedSave: {},
	PressedSaveHotkey: {},
	RequestedClose: {},
})

const RENAME_HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.RENAME_SESSION_DIALOG],
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	stopPropagation: true,
} as const

const NAME_INPUT_ID = 'rename-session-name'

const RenameSessionDialogContentDef = Html.component({
	name: 'RenameSessionDialogContent',
	props: RenameSessionDialogProps,
	model: Schema.Struct({ name: Schema.String }),
	message: RenameSessionDialogContentMessage,
	events: RenameSessionDialogEvents,
})

const canSaveOf = (input: { sessionId: string | null; currentName: string; name: string }) => {
	const trimmedName = input.name.trim()
	return Boolean(input.sessionId && trimmedName && trimmedName !== input.currentName.trim())
}

export const RenameSessionDialogContent = RenameSessionDialogContentDef.make({
	init: ({ props }) => ({ name: props.currentName }),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		RequestedSave: ($) => {
			const trimmedName = $.model.name.trim()
			const { sessionId } = $.props
			if (sessionId === null || sessionId === '' || trimmedName === '') {
				return $.model
			}
			return $.emit(
				RenameSessionDialogEvents.Saved({ sessionId, name: trimmedName }),
				RenameSessionDialogEvents.RequestedClose(),
			)
		},
		PressedSaveHotkey: ($) => {
			const trimmedName = $.model.name.trim()
			const { sessionId } = $.props
			if (!canSaveOf({ sessionId, currentName: $.props.currentName, name: $.model.name }) || sessionId === null) {
				return $.model
			}
			return $.emit(
				RenameSessionDialogEvents.Saved({ sessionId, name: trimmedName }),
				RenameSessionDialogEvents.RequestedClose(),
			)
		},
		RequestedClose: ($) => $.emit(RenameSessionDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		props.isOpen &&
			Subscription.make(
				'rename-session-save-hotkey',
				hotkeyStream('mod+enter', RENAME_HOTKEY_OPTIONS).pipe(
					Stream.map(() => RenameSessionDialogContentMessage.PressedSaveHotkey()),
				),
			),
		props.isOpen &&
			Subscription.make(
				'rename-session-escape-hotkey',
				hotkeyStream('escape', RENAME_HOTKEY_OPTIONS).pipe(
					Stream.map(() => RenameSessionDialogContentMessage.RequestedClose()),
				),
			),
		props.isOpen &&
			Subscription.make(
				'rename-session-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.RENAME_SESSION_DIALOG,
					rootScopeDisabled: true,
					componentName: 'RenameSessionDialog',
				}),
			),
	],
	view: (h, model) => {
		const canSave = canSaveOf({ sessionId: h.props.sessionId, currentName: h.props.currentName, name: model.name })
		return Dialog(h, {
			props: { open: h.props.isOpen },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => RenameSessionDialogContentMessage.RequestedClose(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(DialogTitle(h, dialog).children('Rename session')),
						h.div.class('space-y-2').children(
							Label(h).attr('for', NAME_INPUT_ID).children('Session name'),
							Input(h)
								.attr('id', NAME_INPUT_ID)
								.value(model.name)
								.on('input', ({ value }) => RenameSessionDialogContentMessage.UpdatedName({ value }))
								.on('keydown', ({ key }) =>
									key === 'Enter' ? RenameSessionDialogContentMessage.RequestedSave() : undefined,
								),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { type: 'button', variant: 'secondary' })
								.on('click', RenameSessionDialogContentMessage.RequestedClose())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { type: 'button' })
								.disabled(!canSave)
								.on('click', RenameSessionDialogContentMessage.RequestedSave())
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

const RenameSessionDialogMessage = UiSchema.TaggedEnum({
	SavedRename: { sessionId: Schema.String, name: Schema.String },
	RequestedCloseRename: {},
})

// The name is the dialog's own state: the content is keyed on what it was opened for, so it starts over from `currentName` as the React dialog did.
export const RenameSessionDialog = Html.component({
	name: 'RenameSessionDialog',
	props: RenameSessionDialogProps,
	model: Schema.Struct({}),
	message: RenameSessionDialogMessage,
	events: RenameSessionDialogEvents,
}).make({
	init: () => ({}),
	update: {
		SavedRename: ($, { sessionId, name }) => $.emit(RenameSessionDialogEvents.Saved({ sessionId, name })),
		RequestedCloseRename: ($) => $.emit(RenameSessionDialogEvents.RequestedClose()),
	},
	view: (h) => {
		const { sessionId, currentName, isOpen } = h.props
		return RenameSessionDialogContent(h, {
			key: `${sessionId ?? 'none'}:${currentName}:${isOpen ? 'open' : 'closed'}`,
			props: { sessionId, currentName, isOpen },
			onEmit: {
				Saved: ({ sessionId: savedSessionId, name }) =>
					RenameSessionDialogMessage.SavedRename({ sessionId: savedSessionId, name }),
				RequestedClose: () => RenameSessionDialogMessage.RequestedCloseRename(),
			},
		})
	},
})
