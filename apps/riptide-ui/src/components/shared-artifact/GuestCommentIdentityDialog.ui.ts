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
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'

export const GuestCommentIdentityDialogProps = Schema.Struct({
	open: Schema.Boolean,
})

export const GuestCommentIdentityDialogEvents = UiSchema.TaggedEnum({
	Submitted: { guestName: Schema.String, guestEmail: Schema.optional(Schema.String) },
	RequestedBack: {},
})

const GuestCommentIdentityDialogMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	UpdatedEmail: { value: Schema.String },
	ClickedBack: {},
	ClickedContinue: {},
	PressedSubmitHotkey: {},
	PressedCancelHotkey: {},
})

const submitShortcut = hotkeysCatalog.textEditing.shortcuts.submit
const cancelShortcut = hotkeysCatalog.global.shortcuts.unfocusOrBack

const GuestCommentIdentityDialogDef = Html.component({
	name: 'GuestCommentIdentityDialog',
	props: GuestCommentIdentityDialogProps,
	model: Schema.Struct({ name: Schema.String, email: Schema.String }),
	message: GuestCommentIdentityDialogMessage,
	events: GuestCommentIdentityDialogEvents,
})

const requestedBack = GuestCommentIdentityDialogDef.update(($) =>
	$.emit(GuestCommentIdentityDialogEvents.RequestedBack()),
)

// The button is disabled without a name; the hotkey checks the same.
const submit = GuestCommentIdentityDialogDef.update(($) =>
	$.model.name.trim()
		? $.emit(
				GuestCommentIdentityDialogEvents.Submitted({
					guestName: $.model.name,
					guestEmail: $.model.email || undefined,
				}),
			)
		: $.model,
)

const hotkeyOptions = {
	enableOnFormTags: true,
	enableOnContentEditable: true,
	scopes: [HOTKEY_SCOPES.GUEST_COMMENT_IDENTITY_DIALOG],
	preventDefault: true,
	stopPropagation: true,
} as const

type GuestCommentIdentityDialogMessage = typeof GuestCommentIdentityDialogMessage.Type

const Fields = (
	h: Html.H<GuestCommentIdentityDialogMessage>,
	model: { readonly name: string; readonly email: string },
) =>
	h.div.class('grid gap-4 py-2').children(
		h.div.class('grid gap-2').children(
			Label(h).attr('for', 'guest-comment-name').children('Name'),
			Input(h)
				.attrs({ id: 'guest-comment-name', maxlength: '100' })
				.value(model.name)
				.on('input', ({ value }) => GuestCommentIdentityDialogMessage.UpdatedName({ value })),
		),
		h.div.class('grid gap-2').children(
			Label(h).attr('for', 'guest-comment-email').children('Email (optional)'),
			Input(h, { type: 'email' })
				.attrs({ id: 'guest-comment-email', maxlength: '320' })
				.value(model.email)
				.on('input', ({ value }) => GuestCommentIdentityDialogMessage.UpdatedEmail({ value })),
		),
	)

const Footer = (h: Html.H<GuestCommentIdentityDialogMessage>, model: { readonly name: string }) =>
	DialogFooter(h).children(
		Button(h, { variant: 'secondary' })
			.on('click', () => GuestCommentIdentityDialogMessage.ClickedBack())
			.children(
				'Back',
				h.span
					.attr('aria-hidden', 'true')
					.children(KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
			),
		Button(h)
			.disabled(!model.name.trim())
			.on('click', () => GuestCommentIdentityDialogMessage.ClickedContinue())
			.children(
				'Continue',
				h.span
					.attr('aria-hidden', 'true')
					.children(
						KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
							formatShortcut(submitShortcut.display),
						),
					),
			),
	)

export const GuestCommentIdentityDialog = GuestCommentIdentityDialogDef.make({
	init: () => ({ name: '', email: '' }),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		UpdatedEmail: ($, { value }) => $.evolve({ email: value }),
		ClickedBack: requestedBack,
		ClickedContinue: submit,
		PressedSubmitHotkey: submit,
		PressedCancelHotkey: requestedBack,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.GUEST_COMMENT_IDENTITY_DIALOG,
					rootScopeDisabled: true,
					componentName: 'GuestCommentIdentityDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'submit-hotkey',
				hotkeyStream(submitShortcut.reactHotkeys, hotkeyOptions).pipe(
					Stream.map(() => GuestCommentIdentityDialogMessage.PressedSubmitHotkey()),
				),
			),
		props.open &&
			Subscription.make(
				'cancel-hotkey',
				hotkeyStream(cancelShortcut.reactHotkeys, hotkeyOptions).pipe(
					Stream.map(() => GuestCommentIdentityDialogMessage.PressedCancelHotkey()),
				),
			),
	],
	view: (h, model) =>
		Dialog(h, {
			props: { open: h.props.open },
			// No onOpenChange and onEscapeKeyDown preventDefault: only Back and the Escape hotkey leave the dialog.
			onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
			view: (dialog) =>
				DialogContent(h, dialog, {
					showCloseButton: false,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children('Add your name'),
							DialogDescription(h, dialog).children('Your name appears with comments on this artifact.'),
						),
						Fields(h, model),
						Footer(h, model),
					],
				}) ?? View.text(''),
		}),
})
