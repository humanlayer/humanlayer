import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { DataTable } from '@humanlayer/ui/administration/DataTable.ui'
import { getNextEditableRole, type OrganizationMember } from '@humanlayer/ui/administration/member'
import { MemberLifecycleConfirmationDialog } from '@humanlayer/ui/administration/members/MemberLifecycleConfirmationDialog.ui'
import { createOrganizationMemberColumns } from '@humanlayer/ui/administration/members/organization-member-columns.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { UserPlus } from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

type UserList = RiptideApiOutputs['auth']['admin']['users']['list']

const LifecycleAction = Schema.Literals(['deactivate', 'remove'])

const DestructiveUserAction = Schema.Struct({ type: LifecycleAction, user: opaque<OrganizationMember>() })

// `onUserSelect(user)`.
export const UsersTableEvents = UiSchema.TaggedEnum({
	RequestedSelectUser: { user: opaque<OrganizationMember>() },
})

const UsersTableMessage = UiSchema.TaggedEnum({
	ChangedUsers: { users: opaque<QueryObserverResult<UserList>>() },
	ChangedCollectionEnabled: { collectionEnabled: Schema.Boolean },
	UpdatedGlobalFilter: { value: Schema.String },
	PickedRoleFilter: { value: Schema.String },
	PickedStatusFilter: { value: Schema.String },
	ClickedSortJoined: { descending: Schema.Boolean },
	ClickedSelectUser: { user: opaque<OrganizationMember>() },
	ClickedChangeRole: { user: opaque<OrganizationMember>() },
	ClickedReactivate: { userId: Schema.String },
	ClickedRequestLifecycleAction: { action: LifecycleAction, user: opaque<OrganizationMember>() },
	ToggledMetricsAdvanced: { userId: Schema.String, enabled: Schema.Boolean },
	ClickedConfirmLifecycleAction: {},
	RequestedCloseLifecycleDialog: {},
	ClickedInviteLink: {},
	FinishedUpdateRole: {},
	RemovedUser: {},
	FinishedRemoveUser: {},
	FailedRemoveUser: {},
	DeactivatedUser: {},
	FinishedDeactivateUser: {},
	FailedDeactivateUser: {},
	FinishedReactivateUser: {},
	FinishedSetMetricsAdvanced: {},
})
type Message = typeof UsersTableMessage.Type

const ROLE_ITEMS = [
	{ value: 'all', label: 'All Roles' },
	{ value: 'admin', label: 'Admin' },
	{ value: 'member', label: 'Member' },
]

const STATUS_ITEMS = [
	{ value: 'all', label: 'All Statuses' },
	{ value: 'active', label: 'Active' },
	{ value: 'inactive', label: 'Inactive' },
]

const invalidateUsersListQuery = () => {
	const { queryClient: api } = readApi()
	return readQueryClient().invalidateQueries({ queryKey: api.auth.admin.users.list.key({}) })
}

const reportError = (error: unknown, fallback: string, action: string): void => {
	Sentry.captureException(error instanceof Error ? error : new Error(fallback), { tags: { action } })
}

// `updateRoleMutation.mutate({ userId, roleSlug: getNextEditableRole(user.role) })`.
const UpdateRole = Command.make(
	'cloud/users-table/UpdateRole',
	{ args: { userId: Schema.String, role: Schema.String } },
	({ userId, role }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (variables: { userId: string; roleSlug: 'admin' | 'member' }) =>
						client.auth.admin.users.updateRole(variables),
					onSuccess: async () => {
						toast.success('User role updated successfully')
						await invalidateUsersListQuery()
					},
					onError: (error) => {
						reportError(error, 'Failed to update user role', 'update_user_role')
						toast.error('Failed to update user role')
					},
				},
				{ userId, roleSlug: getNextEditableRole(role) },
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersTableMessage.FinishedUpdateRole(),
				onFailure: (): Message => UsersTableMessage.FinishedUpdateRole(),
			}),
		),
)

// `removeUserMutation.mutate(userId)`: the mutation, then `FinishRemoveUser` for what its `onSuccess` did after the dialog closed.
const RemoveUser = Command.make('cloud/users-table/RemoveUser', { args: { userId: Schema.String } }, ({ userId }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		return mutate(
			{
				mutationFn: (id: string) => client.auth.admin.users.remove({ userId: id }),
				onError: (error) => {
					reportError(error, 'Failed to remove user', 'remove_user')
					toast.error('Failed to remove user')
				},
			},
			userId,
		)
	}).pipe(
		Effect.match({
			onSuccess: (): Message => UsersTableMessage.RemovedUser(),
			onFailure: (): Message => UsersTableMessage.FailedRemoveUser(),
		}),
	),
)

const FinishRemoveUser = Command.make('cloud/users-table/FinishRemoveUser', {}, () =>
	Effect.sync(() => toast.success('User removed from organization')).pipe(
		Effect.andThen(Effect.promise(invalidateUsersListQuery)),
		Effect.as(UsersTableMessage.FinishedRemoveUser()),
	),
)

// `deactivateUserMutation.mutate(userId)`.
const DeactivateUser = Command.make(
	'cloud/users-table/DeactivateUser',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.users.deactivate({ userId: id }),
					onError: (error) => {
						reportError(error, 'Failed to deactivate user', 'deactivate_user')
						toast.error(error instanceof Error ? error.message : 'Failed to deactivate user')
					},
				},
				userId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersTableMessage.DeactivatedUser(),
				onFailure: (): Message => UsersTableMessage.FailedDeactivateUser(),
			}),
		),
)

const FinishDeactivateUser = Command.make('cloud/users-table/FinishDeactivateUser', {}, () =>
	Effect.sync(() => toast.success('User deactivated')).pipe(
		Effect.andThen(Effect.promise(invalidateUsersListQuery)),
		Effect.as(UsersTableMessage.FinishedDeactivateUser()),
	),
)

// `reactivateUserMutation.mutate(userId)`.
const ReactivateUser = Command.make(
	'cloud/users-table/ReactivateUser',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.users.reactivate({ userId: id }),
					onSuccess: async () => {
						toast.success('User reactivated')
						await invalidateUsersListQuery()
					},
					onError: (error) => {
						reportError(error, 'Failed to reactivate user', 'reactivate_user')
						toast.error(error instanceof Error ? error.message : 'Failed to reactivate user')
					},
				},
				userId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersTableMessage.FinishedReactivateUser(),
				onFailure: (): Message => UsersTableMessage.FinishedReactivateUser(),
			}),
		),
)

// `setMetricsAdvancedMutation.mutate({ userId, enabled })`.
const SetMetricsAdvanced = Command.make(
	'cloud/users-table/SetMetricsAdvanced',
	{ args: { userId: Schema.String, enabled: Schema.Boolean } },
	(input) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (variables: { userId: string; enabled: boolean }) =>
						client.auth.admin.users.setMetricsAdvancedEnabled(variables),
					onSuccess: async (result) => {
						toast.success(
							result.metricsAdvancedEnabled ? 'Advanced metrics enabled' : 'Advanced metrics disabled',
						)
						await invalidateUsersListQuery()
					},
					onError: (error) => {
						reportError(error, 'Failed to update advanced metrics', 'set_metrics_advanced')
						toast.error('Failed to update advanced metrics')
					},
				},
				{ userId: input.userId, enabled: input.enabled },
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersTableMessage.FinishedSetMetricsAdvanced(),
				onFailure: (): Message => UsersTableMessage.FinishedSetMetricsAdvanced(),
			}),
		),
)

// `<Link to="/admin/invitations">`.
const GoToInvitations = Command.make('cloud/users-table/GoToInvitations', {}, () =>
	navigate({ to: '/admin/invitations' }).pipe(Effect.as(Component.noop)),
)

const columnFiltersOf = (roleFilter: string, statusFilter: string) =>
	[
		{ id: 'role', value: roleFilter },
		{ id: 'status', value: statusFilter },
	].filter((filter) => filter.value !== 'all')

// The members card of the admin page: `UsersTable(h, { key?, props: {}, onEmit: { RequestedSelectUser: ({ user }) => msg } })`.
export const UsersTable = Html.component({
	name: 'CloudUsersTable',
	props: Schema.Struct({}),
	model: Schema.Struct({
		sorting: Schema.Array(Schema.Struct({ id: Schema.String, desc: Schema.Boolean })),
		roleFilter: Schema.String,
		statusFilter: Schema.String,
		globalFilter: Schema.String,
		destructiveAction: Schema.NullOr(DestructiveUserAction),
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		users: Schema.NullOr(opaque<QueryObserverResult<UserList>>()),
		// `commitTrackingEnabled || prTrackingEnabled`.
		collectionEnabled: Schema.Boolean,
		// `isPending` of each mutation.
		isUpdatingRole: Schema.Boolean,
		isRemoving: Schema.Boolean,
		isDeactivating: Schema.Boolean,
		isReactivating: Schema.Boolean,
		isSettingMetrics: Schema.Boolean,
	}),
	message: UsersTableMessage,
	events: UsersTableEvents,
	restore: false,
}).make({
	init: () => ({
		sorting: [],
		roleFilter: 'all',
		statusFilter: 'all',
		globalFilter: '',
		destructiveAction: null,
		users: null,
		collectionEnabled: false,
		isUpdatingRole: false,
		isRemoving: false,
		isDeactivating: false,
		isReactivating: false,
		isSettingMetrics: false,
	}),
	update: {
		ChangedUsers: ($, { users }) => $.evolve({ users }),
		ChangedCollectionEnabled: ($, { collectionEnabled }) => $.evolve({ collectionEnabled }),
		UpdatedGlobalFilter: ($, { value }) => $.evolve({ globalFilter: value }),
		PickedRoleFilter: ($, { value }) => $.evolve({ roleFilter: value }),
		PickedStatusFilter: ($, { value }) => $.evolve({ statusFilter: value }),
		// `column.toggleSorting(column.getIsSorted() === 'asc')`: one column sorts at a time.
		ClickedSortJoined: ($, { descending }) => $.evolve({ sorting: [{ id: 'createdAt', desc: descending }] }),
		ClickedSelectUser: ($, { user }) => $.emit(UsersTableEvents.RequestedSelectUser({ user })),
		ClickedChangeRole: ($, { user }) =>
			$.evolve({ isUpdatingRole: true }).run(UpdateRole.make({ userId: user.id, role: user.role })),
		ClickedReactivate: ($, { userId }) => $.evolve({ isReactivating: true }).run(ReactivateUser.make({ userId })),
		ClickedRequestLifecycleAction: ($, { action, user }) => $.evolve({ destructiveAction: { type: action, user } }),
		ToggledMetricsAdvanced: ($, { userId, enabled }) =>
			$.evolve({ isSettingMetrics: true }).run(SetMetricsAdvanced.make({ userId, enabled })),
		// `confirmDestructiveAction`: nothing happens without an open confirmation.
		ClickedConfirmLifecycleAction: ($) => {
			const action = $.model.destructiveAction
			if (action === null) {
				return $.model
			}
			return action.type === 'deactivate'
				? $.evolve({ isDeactivating: true }).run(DeactivateUser.make({ userId: action.user.id }))
				: $.evolve({ isRemoving: true }).run(RemoveUser.make({ userId: action.user.id }))
		},
		RequestedCloseLifecycleDialog: ($) => $.evolve({ destructiveAction: null }),
		ClickedInviteLink: ($) => $.run(GoToInvitations.make({})),
		FinishedUpdateRole: ($) => $.evolve({ isUpdatingRole: false }),
		RemovedUser: ($) => $.evolve({ destructiveAction: null }).run(FinishRemoveUser.make({})),
		FinishedRemoveUser: ($) => $.evolve({ isRemoving: false }),
		FailedRemoveUser: ($) => $.evolve({ isRemoving: false }),
		DeactivatedUser: ($) => $.evolve({ destructiveAction: null }).run(FinishDeactivateUser.make({})),
		FinishedDeactivateUser: ($) => $.evolve({ isDeactivating: false }),
		FailedDeactivateUser: ($) => $.evolve({ isDeactivating: false }),
		FinishedReactivateUser: ($) => $.evolve({ isReactivating: false }),
		FinishedSetMetricsAdvanced: ($) => $.evolve({ isSettingMetrics: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'users-table-users',
			apiQueryStream(({ queryClient }) =>
				queryClient.auth.admin.users.list.queryOptions({
					input: {},
					refetchInterval: 60_000, // Refresh every minute
				}),
			).pipe(Stream.map((users) => UsersTableMessage.ChangedUsers({ users }))),
		),
		// Gated on COLLECTION, not on the dashboard display flag: the two are independent switches.
		Subscription.make(
			'users-table-user-info',
			userInfoStream().pipe(
				Stream.map(
					({ commitTrackingEnabled, prTrackingEnabled }) => commitTrackingEnabled || prTrackingEnabled,
				),
				Stream.changes,
				Stream.map((collectionEnabled) => UsersTableMessage.ChangedCollectionEnabled({ collectionEnabled })),
			),
		),
	],
	view: (h, model) => {
		const { users, destructiveAction } = model

		const columns = createOrganizationMemberColumns<Message>({
			onSelect: (user) => UsersTableMessage.ClickedSelectUser({ user }),
			onChangeRole: (user) => UsersTableMessage.ClickedChangeRole({ user }),
			onReactivate: (user) => UsersTableMessage.ClickedReactivate({ userId: user.id }),
			onRequestLifecycleAction: (action, user) =>
				UsersTableMessage.ClickedRequestLifecycleAction({ action, user }),
			onSortJoined: (descending) => UsersTableMessage.ClickedSortJoined({ descending }),
			rolePending: model.isUpdatingRole,
			reactivatePending: model.isReactivating,
			deactivatePending: model.isDeactivating,
			removePending: model.isRemoving,
			metricsAdvanced: model.collectionEnabled
				? {
						onToggle: (user, enabled) =>
							UsersTableMessage.ToggledMetricsAdvanced({ userId: user.id, enabled }),
						pending: model.isSettingMetrics,
					}
				: undefined,
		})

		// Both selects draw their popups inside the filter row, before their triggers.
		const filterRow = Select(h, {
			key: 'role-filter',
			props: { items: ROLE_ITEMS, value: model.roleFilter, placeholder: 'Filter by role' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => UsersTableMessage.PickedRoleFilter({ value }),
			},
			view: (roleSelect) =>
				Select(h, {
					key: 'status-filter',
					props: { items: STATUS_ITEMS, value: model.statusFilter, placeholder: 'Filter by status' },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => UsersTableMessage.PickedStatusFilter({ value }),
					},
					view: (statusSelect) =>
						h.div.class('flex flex-col sm:flex-row gap-2').children(
							Input(h, { class: 'flex-1 sm:max-w-sm' })
								.attr('placeholder', 'Search users...')
								.value(model.globalFilter)
								.on('input', ({ value }) => UsersTableMessage.UpdatedGlobalFilter({ value })),
							SelectContent(h, roleSelect, {
								children: ROLE_ITEMS.map((item) =>
									SelectItem(h, roleSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, roleSelect, {
								class: 'w-full sm:w-[180px]',
								children: [SelectValue(h, roleSelect)],
							}),
							SelectContent(h, statusSelect, {
								children: STATUS_ITEMS.map((item) =>
									SelectItem(h, statusSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, statusSelect, {
								class: 'w-full sm:w-[180px]',
								children: [SelectValue(h, statusSelect)],
							}),
							// `<Button asChild><Link to="/admin/invitations">`: a plain left click navigates inside the app.
							Button(h, {
								class: 'w-full sm:w-auto ml-auto',
								element: h.a.attr('href', hrefOf({ to: '/admin/invitations' })),
							})
								.on(
									'click',
									({ button, ctrl, meta, shift, alt }) =>
										button === 0 && !ctrl && !meta && !shift && !alt
											? UsersTableMessage.ClickedInviteLink()
											: undefined,
									{ preventDefault: true },
								)
								.children(Icon(h, 'UserPlus', UserPlus, { class: 'mr-2 h-4 w-4' }), 'Invite User'),
						),
				}),
		})

		// The confirmation is a top-layer dialog: React drew it beside the card, a component draws one node, so it sits last inside the card.
		return Card(h, { class: 'p-4' }).children(
			CardHeader(h).children(
				CardTitle(h).children('Organization Members'),
				CardDescription(h).children('View and manage active and inactive members in your organization'),
			),
			CardContent(h).children(
				h.div.class('space-y-4').children(
					// Search, filters, and invite button
					filterRow,
					// Table - using the reusable DataTable component
					DataTable(h, {
						columns,
						data: Array.from(users?.data?.users ?? []),
						sorting: [...model.sorting],
						columnFilters: columnFiltersOf(model.roleFilter, model.statusFilter),
						globalFilter: model.globalFilter,
						isLoading: users === null || users.isLoading,
					}),
				),
			),
			destructiveAction === null
				? null
				: MemberLifecycleConfirmationDialog(h, {
						action: destructiveAction.type,
						email: destructiveAction.user.email,
						open: true,
						pending: model.isDeactivating || model.isRemoving,
						onClose: UsersTableMessage.RequestedCloseLifecycleDialog(),
						onConfirm: UsersTableMessage.ClickedConfirmLifecycleAction(),
					}),
		)
	},
})
