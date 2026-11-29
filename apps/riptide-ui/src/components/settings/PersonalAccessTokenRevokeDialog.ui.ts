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
import { Trash2, TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const PersonalAccessTokenRevokeDialogProps = Schema.Struct({
	open: Schema.Boolean,
	tokenName: Schema.String,
	isPending: Schema.Boolean,
})

export const PersonalAccessTokenRevokeDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	Confirmed: {},
})

export const PersonalAccessTokenRevokeDialogMessage = UiSchema.TaggedEnum({
	ClickedCancel: {},
	ClickedConfirm: {},
	PressedConfirmHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
})

const PersonalAccessTokenRevokeDialogDef = Html.component({
	name: 'PersonalAccessTokenRevokeDialog',
	props: PersonalAccessTokenRevokeDialogProps,
	model: Schema.Struct({}),
	message: PersonalAccessTokenRevokeDialogMessage,
	events: PersonalAccessTokenRevokeDialogEvents,
})

const close = PersonalAccessTokenRevokeDialogDef.update(($) =>
	$.emit(PersonalAccessTokenRevokeDialogEvents.RequestedClose()),
)

const confirm = PersonalAccessTokenRevokeDialogDef.update(($) =>
	$.props.isPending ? $.model : $.emit(PersonalAccessTokenRevokeDialogEvents.Confirmed()),
)

export const PersonalAccessTokenRevokeDialog = PersonalAccessTokenRevokeDialogDef.make({
	init: () => ({}),
	update: {
		ClickedCancel: close,
		ClickedConfirm: confirm,
		PressedConfirmHotkey: confirm,
		PressedEscapeHotkey: close,
		RequestedCloseDialog: close,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.PERSONAL_ACCESS_TOKEN_REVOKE_DIALOG,
					rootScopeDisabled: true,
					componentName: 'PersonalAccessTokenRevokeDialog',
				}),
			),
		props.open &&
			!props.isPending &&
			Subscription.make(
				'confirm-hotkey',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.PERSONAL_ACCESS_TOKEN_REVOKE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => PersonalAccessTokenRevokeDialogMessage.PressedConfirmHotkey())),
			),
		props.open &&
			!props.isPending &&
			Subscription.make(
				'escape-hotkey',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: [HOTKEY_SCOPES.PERSONAL_ACCESS_TOKEN_REVOKE_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => PersonalAccessTokenRevokeDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h) => {
		const { open, tokenName, isPending } = h.props
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: the Escape hotkey and the buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'close-press'
						? PersonalAccessTokenRevokeDialogMessage.RequestedCloseDialog()
						: undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-destructive' }).children(
								Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-4' }),
								'Permanently revoke token?',
							),
							DialogDescription(h, dialog).children(
								'The token ',
								h.span.class('font-medium text-foreground').children(tokenName),
								' will stop working immediately. This action cannot be undone.',
							),
						),
						DialogFooter(h).children(
							Button(h, { variant: 'secondary' })
								.on('click', PersonalAccessTokenRevokeDialogMessage.ClickedCancel())
								.disabled(isPending)
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, { variant: 'destructive' })
								.on('click', PersonalAccessTokenRevokeDialogMessage.ClickedConfirm())
								.disabled(isPending)
								.children(
									Icon(h, 'Trash2', Trash2, { class: 'size-3.5' }),
									isPending ? 'Revoking...' : 'Revoke token',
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
