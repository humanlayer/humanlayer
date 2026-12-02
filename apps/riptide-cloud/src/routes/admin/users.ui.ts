import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { findSelectedMember, type OrganizationMember } from '@humanlayer/ui/administration/member'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'

import { UserDetails } from '@/components/UserDetails.ui'
import { UsersTable } from '@/components/UsersTable.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate, readRouter, searchParamStream } from '@/effect-ui/router.ui'

type UserList = RiptideApiOutputs['auth']['admin']['users']['list']

const AdminUsersMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isLoading: Schema.Boolean, isAdmin: Schema.Boolean },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUsers: { users: opaque<QueryObserverResult<UserList>>() },
	// `selectUser(user | null)`.
	RequestedSelectUser: { userId: Schema.NullOr(Schema.String) },
})

// The `userId` search param, as `validateSearch` parsed it (an optional string).
const userIdOf = (value: unknown) => (typeof value === 'string' ? value : null)

// `navigate({ to: '/admin/users', search: user ? { userId: user.id } : {} })`.
const SelectUser = Command.make(
	'cloud/admin-users/SelectUser',
	{ args: { userId: Schema.NullOr(Schema.String) } },
	({ userId }) =>
		navigate({ to: '/admin/users', search: userId === null ? {} : { userId } }).pipe(Effect.as(Component.noop)),
)

// The admin members page: the members table and, beside it, the details of the member named by `?userId=`.
// Draw it as `AdminUsersRoute(h, { props: {} })`.
export const AdminUsersRoute = Html.component({
	name: 'AdminUsersRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		isAdmin: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		users: Schema.NullOr(opaque<QueryObserverResult<UserList>>()),
	}),
	message: AdminUsersMessage,
	restore: false,
}).make({
	init: () => {
		const auth = readBridge(AuthBridge)
		const search: Readonly<Record<string, unknown>> = readRouter().state.location.search
		return {
			isLoading: auth.isLoading,
			isAdmin: auth.roles?.includes('admin') === true,
			userId: userIdOf(search.userId),
			users: null,
		}
	},
	update: {
		ChangedAuth: ($, { isLoading, isAdmin }) => $.evolve({ isLoading, isAdmin }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedUsers: ($, { users }) => $.evolve({ users }),
		RequestedSelectUser: ($, { userId }) => $.run(SelectUser.make({ userId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'admin-users-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({ isLoading: auth.isLoading, isAdmin: auth.roles?.includes('admin') === true })),
				Stream.changesWith((a, b) => a.isLoading === b.isLoading && a.isAdmin === b.isAdmin),
				Stream.map((auth) => AdminUsersMessage.ChangedAuth(auth)),
			),
		),
		Subscription.make(
			'admin-users-user-id',
			searchParamStream('userId').pipe(
				Stream.map(userIdOf),
				Stream.changes,
				Stream.map((userId) => AdminUsersMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'admin-users-list',
			apiQueryStream(({ queryClient }) => queryClient.auth.admin.users.list.queryOptions({ input: {} })).pipe(
				Stream.map((users) => AdminUsersMessage.ChangedUsers({ users })),
			),
		),
		// `navigate({ to: '/artifacts' })` for a signed-in user who is not an admin.
		!model.isLoading &&
			!model.isAdmin &&
			Subscription.make(
				'admin-users-redirect',
				Stream.fromEffect(navigate({ to: '/artifacts' })).pipe(Stream.drain),
			),
	],
	view: (h, model) => {
		if (model.isLoading || !model.isAdmin) {
			return View.text('')
		}

		const users = model.users?.data?.users ?? []
		const selectedUser: OrganizationMember | null = findSelectedMember(users, model.userId ?? undefined) ?? null

		return h.div.class('p-6 space-y-6').children(
			h.div.class('grid grid-cols-1 lg:grid-cols-3 gap-6').children(
				h.div.class(selectedUser ? 'lg:col-span-2' : 'lg:col-span-3').children(
					UsersTable(h, {
						props: {},
						onEmit: {
							RequestedSelectUser: ({ user }) =>
								AdminUsersMessage.RequestedSelectUser({ userId: user.id }),
						},
					}),
				),
				selectedUser &&
					h.div.class('lg:col-span-1').children(
						UserDetails(h, {
							props: { user: selectedUser },
							onEmit: { RequestedClose: () => AdminUsersMessage.RequestedSelectUser({ userId: null }) },
						}),
					),
			),
		)
	},
})
