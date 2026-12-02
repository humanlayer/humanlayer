import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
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
import { Schema, Stream } from 'effect'
import { Clock3, Trash2, Users } from 'lucide'

import { UserSelector } from '@/components/UserSelector.ui'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { MultiplayerPromptingDuration } from '@/hooks/stores/settingsStore'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'

export const DURATIONS: Array<{ value: MultiplayerPromptingDuration; label: string }> = [
	{ value: '15m', label: '15m' },
	{ value: '30m', label: '30m' },
	{ value: '1h', label: '1h' },
	{ value: '2h', label: '2h' },
	{ value: '1d', label: '1d' },
	{ value: 'unlimited', label: 'No limit' },
]

export function initials(member: OrgMember) {
	return `${member.firstName?.[0] ?? ''}${member.lastName?.[0] ?? ''}` || member.email[0]?.toUpperCase() || '?'
}

const DurationSchema = Schema.Literals(['15m', '30m', '1h', '2h', '1d', 'unlimited'])

export const MultiplayerPromptingDialogProps = Schema.Struct({
	open: Schema.Boolean,
	members: opaque<OrgMember[]>(),
	currentUserIds: Schema.Array(Schema.String),
	activeLabel: Schema.optional(Schema.String),
	// A seed, read once when the dialog starts: the parent keys the dialog by `open` and the roster to start it over.
	initialDuration: DurationSchema,
	isPending: Schema.optional(Schema.Boolean),
})

// The React callbacks: `onOpenChange(false)`, `onSave(value)` and `onEnd()`.
export const MultiplayerPromptingDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	RequestedSave: { userIds: Schema.Array(Schema.String), duration: DurationSchema },
	RequestedEnd: {},
})

export const MultiplayerPromptingDialogMessage = UiSchema.TaggedEnum({
	PickedUser: { userId: Schema.String },
	ClickedRemoveUser: { userId: Schema.String },
	ClickedDuration: { duration: DurationSchema },
	ClickedEnd: {},
	ClickedClose: {},
	ClickedSave: {},
	PressedSubmitHotkey: {},
	RequestedCloseDialog: {},
})

const MultiplayerPromptingDialogDef = Html.component({
	name: 'MultiplayerPromptingDialog',
	props: MultiplayerPromptingDialogProps,
	model: Schema.Struct({ userIds: Schema.Array(Schema.String), duration: DurationSchema }),
	message: MultiplayerPromptingDialogMessage,
	events: MultiplayerPromptingDialogEvents,
	restore: false,
})

const close = MultiplayerPromptingDialogDef.update(($) => $.emit(MultiplayerPromptingDialogEvents.RequestedClose()))

// `submit`: nothing is saved without a person.
const submit = MultiplayerPromptingDialogDef.update(($) =>
	$.model.userIds.length > 0
		? $.emit(
				MultiplayerPromptingDialogEvents.RequestedSave({
					userIds: $.model.userIds,
					duration: $.model.duration,
				}),
			)
		: $.model,
)

// `MultiplayerPromptingDialog(h, { props: { open, members, currentUserIds, activeLabel?, initialDuration, isPending? }, onEmit: { RequestedClose, RequestedSave: ({ userIds, duration }), RequestedEnd } })`.
// Drawn with no trigger: the parent decides `open`.
export const MultiplayerPromptingDialog = MultiplayerPromptingDialogDef.make({
	init: ($) => ({ userIds: $.props.currentUserIds, duration: $.props.initialDuration }),
	update: {
		PickedUser: ($, { userId }) => $.evolve({ userIds: (ids) => [...ids, userId] }),
		ClickedRemoveUser: ($, { userId }) => $.evolve({ userIds: (ids) => ids.filter((value) => value !== userId) }),
		ClickedDuration: ($, { duration }) => $.evolve({ duration }),
		ClickedEnd: ($) => $.emit(MultiplayerPromptingDialogEvents.RequestedEnd()),
		ClickedClose: close,
		ClickedSave: submit,
		PressedSubmitHotkey: submit,
		RequestedCloseDialog: close,
	},
	subscriptions: ({ props }) => [
		props.open &&
			Subscription.make(
				'submit-hotkey',
				appHotkeyStream('mod+enter', { scopes: [HOTKEY_SCOPES.MULTIPLAYER_PROMPTING_DIALOG] }).pipe(
					Stream.map(() => MultiplayerPromptingDialogMessage.PressedSubmitHotkey()),
				),
			),
	],
	view: (h, model) => {
		const { open, members, currentUserIds, activeLabel, isPending } = h.props
		const { userIds, duration } = model
		const hasAccess = currentUserIds.length > 0
		const memberMap = new Map(members.map((member) => [member.id, member]))
		const availableMembers = members.filter((member) => !userIds.includes(member.id))

		const roster = userIds.map((id) => {
			const member = memberMap.get(id)
			if (!member) {
				return undefined
			}
			const name = [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
			return h.div
				.key(id)
				.class('flex shrink-0 items-center gap-2 border bg-background px-2 py-1.5')
				.children(
					Avatar(h, {
						key: id,
						props: { src: member.profilePictureUrl ?? '' },
						view: (avatar) =>
							AvatarRoot(h, avatar, { class: 'size-[22px]' }).children(
								AvatarImage(h, avatar),
								AvatarFallback(h, avatar)?.children(initials(member)),
							),
					}),
					h.div.class('min-w-0 flex-1 truncate text-xs').children(name),
					Button(h, {
						variant: 'ghost',
						size: 'icon',
						class: 'size-8 text-muted-foreground hover:text-destructive',
					})
						.attr('aria-label', `Remove ${name}`)
						.on('click', MultiplayerPromptingDialogMessage.ClickedRemoveUser({ userId: id }))
						.children(Icon(h, 'Trash2', Trash2, { class: 'size-4' })),
				)
		})

		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => MultiplayerPromptingDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'gap-0 p-0 sm:max-w-[440px]',
					attrs: { 'data-testid': 'multiplayer-prompting-dialog' },
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2 px-5 pt-5' }).children(
								Icon(h, 'Users', Users, { class: 'size-4 text-accent' }),
								'Multiplayer Prompting',
							),
							DialogDescription(h, dialog, { class: 'border-b px-5 pb-4 pt-1' }).children(
								hasAccess
									? 'Manage who can prompt this session'
									: 'Let teammates send prompts to this session',
							),
						),
						activeLabel
							? h.div
									.class(
										'mx-5 mt-4 flex items-center border border-accent bg-accent/10 px-3 py-2 text-xs text-accent',
									)
									.children(
										h.span.children('● Sharing active'),
										h.span
											.class('ml-auto flex items-center gap-1 text-foreground')
											.children(
												Icon(h, 'Clock3', Clock3, { class: 'lucide-clock3 size-3' }),
												' ',
												activeLabel,
											),
									)
							: undefined,
						h.div.class('space-y-5 px-5 py-4').children(
							h.div.class('space-y-2').children(
								h.div
									.class('text-xs font-semibold')
									.children(hasAccess ? 'People with access' : 'Add people'),
								UserSelector(h, {
									props: { users: availableMembers, placeholder: 'Search by name or email...' },
									onEmit: {
										Picked: ({ userId }) =>
											MultiplayerPromptingDialogMessage.PickedUser({ userId }),
									},
								}),
								h.div
									.class('mt-2 flex max-h-[132px] flex-col gap-1.5 overflow-y-auto')
									.attr('data-testid', 'multiplayer-roster')
									.children(roster),
							),
							h.div.children(
								h.div
									.class('mb-2 text-xs font-semibold')
									.children(
										'Time limit ',
										h.span
											.class('font-normal text-accent')
											.children('· remembers your last choice'),
									),
								h.div.class('flex flex-wrap gap-2').children(
									DURATIONS.map((option) =>
										Button(h, {
											type: 'button',
											variant: duration === option.value ? 'default' : 'outline',
											size: 'sm',
											class: 'h-7 px-3 text-xs',
										})
											.key(option.value)
											.on(
												'click',
												MultiplayerPromptingDialogMessage.ClickedDuration({
													duration: option.value,
												}),
											)
											.children(option.label),
									),
								),
								h.div
									.class('mt-2 text-[10px] text-muted-foreground')
									.children(
										hasAccess
											? 'Pick a duration to reset the countdown from now. No limit lasts until you end it.'
											: 'Everyone shares one countdown. No limit lasts until you end it.',
									),
							),
						),
						DialogFooter(h, { class: 'border-t px-5 py-3 sm:justify-between' }).children(
							h.div.children(
								hasAccess
									? Button(h, { variant: 'destructive', size: 'sm' })
											.disabled(isPending === true)
											.on('click', MultiplayerPromptingDialogMessage.ClickedEnd())
											.children('End sharing')
									: undefined,
							),
							h.div.class('flex gap-2').children(
								Button(h, { variant: 'outline', size: 'sm' })
									.on('click', MultiplayerPromptingDialogMessage.ClickedClose())
									.children(hasAccess ? 'Close' : 'Cancel', ' ', KeyboardShortcut(h).children('Esc')),
								Button(h, { size: 'sm' })
									.disabled(userIds.length === 0 || isPending === true)
									.on('click', MultiplayerPromptingDialogMessage.ClickedSave())
									.children(
										isPending ? 'Saving...' : hasAccess ? 'Save' : 'Grant access',
										' ',
										KeyboardShortcut(h).children('⌘+ENTER'),
									),
							),
						),
					],
				}) ?? View.text(''),
		})
	},
})
