import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Check, ChevronsUpDown } from 'lucide'

export function getUserInitials(firstName?: string, lastName?: string, email?: string): string {
	if (firstName || lastName) {
		return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase()
	}
	return email ? email.charAt(0).toUpperCase() : '?'
}

const UserSelectorMessage = UiSchema.TaggedEnum({
	ChangedPopoverOpen: { open: Schema.Boolean },
	PressedTriggerKey: {},
	PickedUser: { value: Schema.String },
})

export const UserSelectorProps = Schema.Struct({
	users: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			email: Schema.String,
			firstName: Schema.optional(Schema.String),
			lastName: Schema.optional(Schema.String),
			profilePictureUrl: Schema.optional(Schema.String),
		}),
	),
	selectedUserId: Schema.optional(Schema.NullOr(Schema.String)),
	placeholder: Schema.optional(Schema.String),
	class: Schema.optional(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

export const UserSelectorEvents = UiSchema.TaggedEnum({ Picked: { userId: Schema.String } })

const LISTBOX_ID = 'user-selector-listbox'
const USER_GROUP = 'users'

type Member = (typeof UserSelectorProps.Type.users)[number]

const fullNameOf = (member: Member) => [member.firstName, member.lastName].filter(Boolean).join(' ')

// What cmdk filtered and reported for an item.
const searchValueOf = (member: Member) => `${fullNameOf(member)} ${member.email}`

const triggerKeyMessage = (event: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean }) =>
	!(event.meta || event.ctrl) && (event.key === 'Enter' || event.key === ' ')
		? UserSelectorMessage.PressedTriggerKey()
		: undefined

// The member picker: a combobox button over a popover with a searchable list. The popover and its trigger share a
// `contents` wrapper, as a top-layer popup can't sit inside the trigger button.
// Draw it as `UserSelector(h, { props: { users, selectedUserId?, placeholder?, class?, disabled? }, onEmit: { Picked: ({ userId }) => msg } })`.
export const UserSelector = Html.component({
	name: 'UserSelector',
	props: UserSelectorProps,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: UserSelectorMessage,
	events: UserSelectorEvents,
}).make({
	init: () => ({ open: false }),
	update: {
		ChangedPopoverOpen: ($, { open }) => $.evolve({ open }),
		PressedTriggerKey: ($) => $.evolve({ open: (open) => !open }),
		PickedUser: ($, { value }) => {
			const member = $.props.users.find((candidate) => searchValueOf(candidate) === value)
			return member === undefined
				? $.model
				: $.evolve({ open: false }).emit(UserSelectorEvents.Picked({ userId: member.id }))
		},
	},
	view: (h, model) => {
		const { users, placeholder = 'Add a user...', disabled = false, selectedUserId = null } = h.props
		const selectedUser = selectedUserId ? users.find((user) => user.id === selectedUserId) : undefined
		const selectedUserName = selectedUser ? fullNameOf(selectedUser) || selectedUser.email : undefined

		return Popover(h, {
			props: { open: model.open, align: 'start', sideOffset: 4, collisionPadding: 16 },
			onEmit: { ChangedOpen: ({ open }) => UserSelectorMessage.ChangedPopoverOpen({ open }) },
			view: (popover) =>
				h.div.class('contents').children(
					PopoverContent(h, popover, {
						class: 'max-h-[min(16rem,var(--available-height))] w-[var(--anchor-width)] max-w-[calc(100vw-2rem)] overflow-hidden p-0',
						children: [
							Command(h, {
								props: {
									items: users.map((member) => ({ value: searchValueOf(member), group: USER_GROUP })),
								},
								onEmit: {
									Typed: () => undefined,
									Picked: ({ value }) => UserSelectorMessage.PickedUser({ value }),
									Highlighted: () => undefined,
								},
								view: (command) =>
									CommandRoot(h, command).children(
										CommandInput(h, command, { placeholder: 'Search users...' }),
										CommandList(h, command, {
											class: 'max-h-52 overflow-y-auto overscroll-contain',
											children: [
												CommandEmpty(h, command, {
													children: [
														users.length === 0 ? 'No users available' : 'No users found',
													],
												}),
												...command.layout.map((segment) =>
													CommandGroup(h, {
														group: USER_GROUP,
														children: segment.items.map((item) => {
															const member = users.find(
																(candidate) => searchValueOf(candidate) === item.value,
															)
															if (member === undefined) {
																return undefined
															}
															const fullName = fullNameOf(member)
															const displayName = fullName || member.email
															const initials = getUserInitials(
																member.firstName,
																member.lastName,
																member.email,
															)

															return CommandItem(h, command, {
																value: item.value,
																class: 'group',
																children: [
																	Avatar(h, {
																		key: member.id,
																		props: { src: member.profilePictureUrl ?? '' },
																		view: (avatar) =>
																			AvatarRoot(h, avatar, {
																				class: 'h-6 w-6 mr-2 shrink-0',
																			}).children(
																				AvatarImage(h, avatar, {
																					alt: displayName,
																				}),
																				AvatarFallback(h, avatar, {
																					class: 'text-xs',
																				})?.children(initials),
																			),
																	}),
																	h.div
																		.class('flex min-w-0 flex-1 flex-col')
																		.children(
																			h.span
																				.class('text-sm truncate')
																				.children(displayName),
																			fullName
																				? h.span
																						.class(
																							'text-xs text-muted-foreground group-data-[selected=true]:text-background truncate',
																						)
																						.children(member.email)
																				: undefined,
																		),
																	Icon(h, 'Check', Check, {
																		class: cn(
																			'ml-auto h-4 w-4 shrink-0',
																			member.id === selectedUserId
																				? 'opacity-100'
																				: 'opacity-0',
																		),
																	}),
																],
															}).key(member.id)
														}),
													}).key(USER_GROUP),
												),
											],
										}).attr('id', LISTBOX_ID),
									),
							}),
						],
					}),
					PopoverTrigger(
						popover,
						Button(h, {
							variant: 'outline',
							class: cn(
								'w-full justify-between font-normal normal-case tracking-normal group text-muted-foreground',
								h.props.class,
							),
						})
							.disabled(disabled || users.length === 0)
							.on('keydown', triggerKeyMessage, { preventDefault: true }),
					)
						.attrs({
							role: 'combobox',
							'aria-expanded': String(model.open),
							'aria-controls': LISTBOX_ID,
						})
						.children(
							h.span
								.class(cn('truncate', selectedUserName && 'text-foreground'))
								.children(selectedUserName ?? placeholder),
							Icon(h, 'ChevronsUpDown', ChevronsUpDown, {
								class: 'h-4 w-4 ml-2 shrink-0 stroke-accent group-hover:stroke-background',
							}),
						),
				),
		})
	},
})
