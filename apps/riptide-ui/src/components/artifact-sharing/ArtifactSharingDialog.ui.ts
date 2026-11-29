import type { View } from '@effect/ui'
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ARTIFACT_PUBLIC_PERMISSIONS, type ArtifactPublicPermission } from '@humanlayer/db/artifact-public-permission'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { Link, LockKeyhole, Users } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'

const Permission = Schema.Literals(ARTIFACT_PUBLIC_PERMISSIONS)

const PERMISSION_ITEMS = [
	{ value: 'off', label: 'No access' },
	{ value: 'view', label: 'Can view' },
	{ value: 'comment', label: 'Can comment' },
]

export const ArtifactSharingDialogProps = Schema.Struct({
	open: Schema.Boolean,
	fileName: Schema.String,
	organizationName: Schema.String,
	permission: Permission,
	canEditPermission: Schema.Boolean,
	publicSharingEnabled: Schema.Boolean,
	isPending: Schema.Boolean,
	canCopy: Schema.Boolean,
})

// `RequestedClose` is the React `onOpenChange(false)`: the dialog never asked to be opened by itself.
export const ArtifactSharingDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	RequestedPermission: { permission: Permission },
	RequestedCopyLink: {},
})

const ArtifactSharingDialogMessage = UiSchema.TaggedEnum({
	PressedCopyShortcut: {},
	PressedCloseShortcut: {},
	PickedPermission: { permission: Permission },
	ClickedCopyLink: {},
	RequestedCloseDialog: {},
})

// A nested headless child's `R` is `any` until it is annotated.
type Content = View.Content<typeof ArtifactSharingDialogMessage.Type, never>

const publicDescriptionOf = (permission: ArtifactPublicPermission) => {
	switch (permission) {
		case 'off':
			return "People without task access can't open the artifact"
		case 'comment':
			return 'Anyone with the link can view and comment without signing in'
		case 'view':
			return 'Anyone with the link can view the artifact without signing in'
	}
}

const isPermission = Schema.is(Permission)

const copyShortcut = hotkeysCatalog.global.shortcuts.copyPrimaryUrl
const closeShortcut = hotkeysCatalog.global.shortcuts.unfocusOrBack

const DIALOG_HOTKEY_OPTIONS = {
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
	stopPropagation: true,
	scopes: [HOTKEY_SCOPES.ARTIFACT_SHARING_DIALOG],
} as const

export const ArtifactSharingDialog = Html.component({
	name: 'ArtifactSharingDialog',
	props: ArtifactSharingDialogProps,
	model: Schema.Struct({}),
	message: ArtifactSharingDialogMessage,
	events: ArtifactSharingDialogEvents,
}).make({
	init: () => ({}),
	update: {
		PressedCopyShortcut: ($) =>
			$.props.canCopy && !$.props.isPending ? $.emit(ArtifactSharingDialogEvents.RequestedCopyLink()) : $.model,
		PressedCloseShortcut: ($) => $.emit(ArtifactSharingDialogEvents.RequestedClose()),
		RequestedCloseDialog: ($) => $.emit(ArtifactSharingDialogEvents.RequestedClose()),
		PickedPermission: ($, { permission }) =>
			$.emit(ArtifactSharingDialogEvents.RequestedPermission({ permission })),
		ClickedCopyLink: ($) => $.emit(ArtifactSharingDialogEvents.RequestedCopyLink()),
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.ARTIFACT_SHARING_DIALOG,
					rootScopeDisabled: true,
					componentName: 'ArtifactSharingDialog',
				}),
			),
		props.open &&
			Subscription.make(
				'copy-hotkey',
				hotkeyStream(copyShortcut.reactHotkeys, DIALOG_HOTKEY_OPTIONS).pipe(
					Stream.map(() => ArtifactSharingDialogMessage.PressedCopyShortcut()),
				),
			),
		props.open &&
			Subscription.make(
				'close-hotkey',
				hotkeyStream(closeShortcut.reactHotkeys, DIALOG_HOTKEY_OPTIONS).pipe(
					Stream.map(() => ArtifactSharingDialogMessage.PressedCloseShortcut()),
				),
			),
	],
	view: (h) => {
		const {
			open,
			fileName,
			organizationName,
			permission,
			canEditPermission,
			publicSharingEnabled,
			isPending,
			canCopy,
		} = h.props
		const permissionControlDisabled = !canEditPermission || !publicSharingEnabled || isPending

		const permissionRow: Content = Select(h, {
			props: {
				items: PERMISSION_ITEMS,
				value: permission,
				disabled: permissionControlDisabled,
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) =>
					isPermission(value)
						? ArtifactSharingDialogMessage.PickedPermission({ permission: value })
						: undefined,
			},
			view: (select) =>
				h.div.class('grid min-h-20 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 p-3').children(
					h.div
						.class('grid size-8 place-items-center border text-primary')
						.children(Icon(h, 'Link', Link, { class: 'size-4' })),
					h.div.children(
						h.div.class('text-sm font-medium').children('Anyone with the link'),
						h.div.class('text-xs text-muted-foreground').children(publicDescriptionOf(permission)),
						publicSharingEnabled
							? undefined
							: h.div
									.class('mt-1 text-xs text-muted-foreground')
									.children('Your organization has turned this off.'),
					),
					SelectContent(h, select, {
						children: PERMISSION_ITEMS.map((item) =>
							SelectItem(h, select, {
								value: item.value,
								children: [item.label],
							}),
						),
					}),
					SelectTrigger(h, select, {
						class: 'w-36',
						children: [SelectValue(h, select)],
					}).attr('aria-label', 'Choose public link permission'),
				),
		})
		return Dialog(h, {
			props: { open },
			// Radix's onEscapeKeyDown was cancelled: the Escape hotkey closes the dialog.
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' ? undefined : ArtifactSharingDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) => {
				const header: Content = DialogHeader(h).children(
					DialogTitle(h, dialog).children('Share artifact'),
					DialogDescription(h, dialog, { class: 'truncate' }).children(fileName),
				)
				const body: Content = h.div
					.class('space-y-3')
					.children(
						h.div.class('text-xs font-medium text-muted-foreground').children('General access'),
						h.div
							.class('divide-y border')
							.children(
								h.div
									.class('grid min-h-20 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 p-3')
									.children(
										h.div
											.class('grid size-8 place-items-center border text-primary')
											.children(Icon(h, 'Users', Users, { class: 'size-4' })),
										h.div.children(
											h.div.class('text-sm font-medium').children('People in ', organizationName),
											h.div
												.class('text-xs text-muted-foreground')
												.children('Members who can open this task'),
										),
										h.div
											.class('flex items-center gap-2 px-2 text-xs text-muted-foreground')
											.children(
												Icon(h, 'LockKeyhole', LockKeyhole, { class: 'size-3.5' }),
												'Can comment',
											),
									),
								permissionRow,
							),
					)
				const footer: Content = DialogFooter(h, { class: 'sm:justify-between' }).children(
					Button(h, { variant: 'outline' })
						.disabled(!canCopy || isPending)
						.on('click', () => ArtifactSharingDialogMessage.ClickedCopyLink())
						.children(
							'Copy link',
							h.span
								.attr('aria-hidden', 'true')
								.children(
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										formatShortcut(copyShortcut.display),
									),
								),
						),
					Button(h, { variant: 'secondary' })
						.on('click', () => ArtifactSharingDialogMessage.RequestedCloseDialog())
						.children(
							'Done',
							h.span
								.attr('aria-hidden', 'true')
								.children(KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
						),
				)
				// DialogContent's popup parts are typed with an open requirement; closing it here keeps the component mountable.
				const content: Content | undefined = DialogContent(h, dialog, {
					class: 'sm:max-w-2xl',
					children: [header, body, footer],
				})
				return content ?? h.text('')
			},
		})
	},
})
