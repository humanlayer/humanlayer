import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@humanlayer/ui/components/sidebar.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import { ChevronsUpDown, LogOut } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'

const User = Schema.Struct({
	firstName: Schema.NullOr(Schema.String),
	lastName: Schema.NullOr(Schema.String),
	email: Schema.String,
	profilePictureUrl: Schema.NullOr(Schema.String),
})

type User = typeof User.Type

const SIGN_OUT = 'sign-out'

const NavUserMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: Schema.NullOr(User) },
	PickedMenuItem: { value: Schema.String },
})

const userOf = (auth: ReturnType<typeof useAuth>): User | null =>
	auth.user
		? {
				firstName: auth.user.firstName ?? null,
				lastName: auth.user.lastName ?? null,
				email: auth.user.email,
				profilePictureUrl: auth.user.profilePictureUrl ?? null,
			}
		: null

const sameUser = (left: User | null, right: User | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.firstName === right.firstName &&
		left.lastName === right.lastName &&
		left.email === right.email &&
		left.profilePictureUrl === right.profilePictureUrl)

const SignOut = Command.make('cloud/nav-user/SignOut', { args: {} }, () =>
	Effect.sync(() => {
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
		return Component.noop
	}),
)

const displayNameOf = (user: User) => [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email

const initialsOf = (displayName: string) =>
	displayName
		.split(' ')
		.map((n) => n[0])
		.join('')
		.toUpperCase()
		.slice(0, 2)

// The signed-in user's menu at the foot of the sidebar. `isMobile` is `useSidebar().isMobile`:
// `NavUser(h, { props: { isMobile: sidebar.isMobile } })`.
export const NavUser = Html.component({
	name: 'NavUser',
	props: Schema.Struct({ isMobile: Schema.Boolean }),
	model: Schema.Struct({ user: Schema.NullOr(User) }),
	message: NavUserMessage,
}).make({
	init: () => ({ user: userOf(readBridge(AuthBridge)) }),
	update: {
		ChangedUser: ($, { user }) => $.evolve({ user }),
		PickedMenuItem: ($, { value }) => (value === SIGN_OUT ? $.evolve({}).run(SignOut.make({})) : $.model),
	},
	subscriptions: () => [
		Subscription.make(
			'nav-user-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(userOf),
				Stream.changesWith(sameUser),
				Stream.map((user) => NavUserMessage.ChangedUser({ user })),
			),
		),
	],
	view: (h, model) => {
		const user = model.user
		if (user === null) {
			return h.text('')
		}
		const displayName = displayNameOf(user)
		const initials = initialsOf(displayName)
		const identity = (key: string, avatarClass: string) => [
			Avatar(h, {
				key: `${key}-avatar`,
				props: { src: user.profilePictureUrl || undefined },
				view: (avatar) =>
					AvatarRoot(h, avatar, { class: avatarClass }).children(
						AvatarImage(h, avatar, { alt: displayName }),
						AvatarFallback(h, avatar, { class: 'rounded-lg' })?.children(initials),
					),
			}),
			h.div
				.key(`${key}-text`)
				.class('grid flex-1 text-left text-sm leading-tight')
				.children(
					h.span.class('truncate font-medium').children(displayName),
					h.span.class('truncate text-xs').children(user.email),
				),
		]

		return SidebarMenu(h).children(
			DropdownMenu(h, {
				props: {
					side: h.props.isMobile ? 'bottom' : 'right',
					align: 'end',
					sideOffset: 4,
					items: [{ value: SIGN_OUT, label: 'Sign out' }],
				},
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => undefined,
					Picked: ({ value }) => NavUserMessage.PickedMenuItem({ value }),
				},
				view: (menu) =>
					SidebarMenuItem(h).children(
						DropdownMenuContent(h, menu, {
							// Radix's `--radix-dropdown-menu-trigger-width` is the kit's `--anchor-width`.
							class: 'w-[--anchor-width] min-w-56 rounded-lg',
							children: [
								DropdownMenuLabel(h, { class: 'p-0 font-normal' }).children(
									h.div
										.class('flex items-center gap-2 px-1 py-1.5 text-left text-sm')
										.children(...identity('label', 'h-8 w-8 rounded-lg')),
								),
								DropdownMenuSeparator(h, menu),
								DropdownMenuItem(h, menu, {
									value: SIGN_OUT,
									children: [
										Icon(h, 'LogOut', LogOut, { class: 'size-4' }),
										h.span.children('Sign out'),
									],
								}),
							],
						}),
						DropdownMenuTrigger(
							menu,
							SidebarMenuButton(h, {
								size: 'lg',
								class: 'data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground',
							}),
						).children(
							...identity('trigger', 'h-8 w-8 rounded-lg'),
							Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'ml-auto size-4' }),
						),
					),
			}),
		)
	},
})
