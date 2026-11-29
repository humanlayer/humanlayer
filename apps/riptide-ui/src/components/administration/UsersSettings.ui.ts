import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { DataTable } from '@humanlayer/ui/administration/DataTable.ui'
import { InvitationsTable } from '@humanlayer/ui/administration/InvitationsTable.ui'
import { findSelectedMember, getNextEditableRole, type OrganizationMember } from '@humanlayer/ui/administration/member'
import {
	MemberDetailsInformation,
	MemberDetailsProfile,
	MemberLifecycleActions,
} from '@humanlayer/ui/administration/members/MemberDetailsSections.ui'
import { MemberLifecycleConfirmationDialog } from '@humanlayer/ui/administration/members/MemberLifecycleConfirmationDialog.ui'
import { createOrganizationMemberColumns } from '@humanlayer/ui/administration/members/organization-member-columns.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Schema, Stream } from 'effect'
import { UserPlus } from 'lucide'
import { toast } from 'sonner'

import { InvitationDialog } from '@/components/administration/InvitationDialog.ui'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

type UserList = RiptideApiOutputs['auth']['admin']['users']['list']
type InvitationList = RiptideApiOutputs['auth']['admin']['invitations']['list']
type SessionStats = RiptideApiOutputs['metrics']['activeUsersSessions']
type CommentStats = RiptideApiOutputs['metrics']['activeUsersComments']

const LifecycleAction = Schema.Literals(['deactivate', 'remove'])

const DestructiveUserAction = Schema.Struct({ type: LifecycleAction, user: opaque<OrganizationMember>() })

const UsersSettingsMessage = UiSchema.TaggedEnum({
	ChangedScope: { scopeKey: Schema.String },
	ChangedUserInfo: { commitTrackingEnabled: Schema.Boolean, prTrackingEnabled: Schema.Boolean },
	ChangedUsers: { users: opaque<QueryObserverResult<UserList>>() },
	ChangedInvitations: { invitations: opaque<QueryObserverResult<InvitationList>>() },
	ChangedSessionStats: { sessionStats: opaque<QueryObserverResult<SessionStats>>() },
	ChangedCommentStats: { commentStats: opaque<QueryObserverResult<CommentStats>>() },
	UpdatedGlobalFilter: { value: Schema.String },
	PickedRoleFilter: { value: Schema.String },
	PickedStatusFilter: { value: Schema.String },
	ClickedSortJoined: { descending: Schema.Boolean },
	ClickedSelectMember: { userId: Schema.String },
	ClickedCloseMemberDetails: {},
	ClickedChangeRole: { userId: Schema.String, role: Schema.String },
	ClickedReactivate: { userId: Schema.String },
	ClickedRequestLifecycleAction: { action: LifecycleAction, user: opaque<OrganizationMember>() },
	ToggledMetricsAdvanced: { userId: Schema.String, enabled: Schema.Boolean },
	ClickedConfirmLifecycleAction: { action: LifecycleAction, userId: Schema.String },
	RequestedCloseLifecycleDialog: {},
	ClickedInvite: {},
	RequestedCloseInvitationDialog: {},
	ClickedRetryUsers: {},
	ClickedRetryInvitations: {},
	ClickedRevokeInvitation: { invitationId: Schema.String },
	SucceededUpdateRole: {},
	FailedUpdateRole: {},
	SucceededRemoveUser: {},
	FailedRemoveUser: {},
	SucceededDeactivateUser: {},
	FailedDeactivateUser: {},
	SucceededReactivateUser: {},
	FailedReactivateUser: {},
	SucceededSetMetricsAdvanced: {},
	FailedSetMetricsAdvanced: {},
	SucceededRevokeInvitation: {},
	FailedRevokeInvitation: {},
})
type Message = typeof UsersSettingsMessage.Type

export const UsersSettingsProps = Schema.Struct({ selectedUserId: Schema.optional(Schema.String) })

// `onSelectedUserIdChange(userId)`: `null` is React's `undefined`, which clears the selection.
export const UsersSettingsEvents = UiSchema.TaggedEnum({
	RequestedSelectedUser: { userId: Schema.NullOr(Schema.String) },
})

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

const isEnabled = (authScope: { readonly userId: string | null; readonly organizationId: string | null }) =>
	Boolean(authScope.userId && authScope.organizationId)

const reportActionError = (error: unknown, fallback: string, action: string): void => {
	if (!isDefinedError(error)) {
		Sentry.captureException(error, { tags: { action } })
	}
	toast.error(error instanceof Error && error.message ? error.message : fallback)
}

const sumActivity = (values?: number[]): number => (values ?? []).reduce((total, value) => total + value, 0)

const invalidateUsers = () => {
	const { queryClient: api, authScope } = readApi()
	const key = api.auth.admin.users.list.queryOptions({ input: {} }).queryKey
	return readQueryClient().invalidateQueries({ queryKey: [...key, authScope] })
}

const invalidateInvitations = () => {
	const { queryClient: api, authScope } = readApi()
	const key = api.auth.admin.invitations.list.queryOptions({ input: {} }).queryKey
	return readQueryClient().invalidateQueries({ queryKey: [...key, authScope] })
}

// `updateRole.mutate({ userId, roleSlug: getNextEditableRole(role) })`.
const UpdateRole = Command.make(
	'app/administration/UpdateMemberRole',
	{ args: { userId: Schema.String, role: Schema.String } },
	({ userId, role }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (input: { userId: string; roleSlug: ReturnType<typeof getNextEditableRole> }) =>
						client.auth.admin.users.updateRole(input),
					onSuccess: async () => {
						await invalidateUsers()
						toast.success('User role updated successfully')
					},
					onError: (error) =>
						reportActionError(error, 'Failed to update user role', 'update_native_user_role'),
				},
				{ userId, roleSlug: getNextEditableRole(role) },
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersSettingsMessage.SucceededUpdateRole(),
				onFailure: (): Message => UsersSettingsMessage.FailedUpdateRole(),
			}),
		),
)

// `remove.mutate(userId)`.
const RemoveUser = Command.make('app/administration/RemoveMember', { args: { userId: Schema.String } }, ({ userId }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		return mutate(
			{
				mutationFn: (id: string) => client.auth.admin.users.remove({ userId: id }),
				onSuccess: async () => {
					await invalidateUsers()
					toast.success('User removed from organization')
				},
				onError: (error) => reportActionError(error, 'Failed to remove user', 'remove_native_user'),
			},
			userId,
		)
	}).pipe(
		Effect.match({
			onSuccess: (): Message => UsersSettingsMessage.SucceededRemoveUser(),
			onFailure: (): Message => UsersSettingsMessage.FailedRemoveUser(),
		}),
	),
)

// `deactivate.mutate(userId)`.
const DeactivateUser = Command.make(
	'app/administration/DeactivateMember',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.users.deactivate({ userId: id }),
					onSuccess: async () => {
						await invalidateUsers()
						toast.success('User deactivated')
					},
					onError: (error) => reportActionError(error, 'Failed to deactivate user', 'deactivate_native_user'),
				},
				userId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersSettingsMessage.SucceededDeactivateUser(),
				onFailure: (): Message => UsersSettingsMessage.FailedDeactivateUser(),
			}),
		),
)

// `reactivate.mutate(userId)`.
const ReactivateUser = Command.make(
	'app/administration/ReactivateMember',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.users.reactivate({ userId: id }),
					onSuccess: async () => {
						await invalidateUsers()
						toast.success('User reactivated')
					},
					onError: (error) => reportActionError(error, 'Failed to reactivate user', 'reactivate_native_user'),
				},
				userId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersSettingsMessage.SucceededReactivateUser(),
				onFailure: (): Message => UsersSettingsMessage.FailedReactivateUser(),
			}),
		),
)

// `setMetrics.mutate({ userId, enabled })`.
const SetMetricsAdvanced = Command.make(
	'app/administration/SetMemberMetricsAdvanced',
	{ args: { userId: Schema.String, enabled: Schema.Boolean } },
	(input) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (variables: { userId: string; enabled: boolean }) =>
						client.auth.admin.users.setMetricsAdvancedEnabled(variables),
					onSuccess: async (result) => {
						await invalidateUsers()
						toast.success(
							result.metricsAdvancedEnabled ? 'Advanced metrics enabled' : 'Advanced metrics disabled',
						)
					},
					onError: (error) =>
						reportActionError(error, 'Failed to update advanced metrics', 'set_native_metrics_advanced'),
				},
				{ userId: input.userId, enabled: input.enabled },
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersSettingsMessage.SucceededSetMetricsAdvanced(),
				onFailure: (): Message => UsersSettingsMessage.FailedSetMetricsAdvanced(),
			}),
		),
)

// `revoke.mutate(invitationId)`.
const RevokeInvitation = Command.make(
	'app/administration/RevokeInvitation',
	{ args: { invitationId: Schema.String } },
	({ invitationId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.invitations.revoke({ invitationId: id }),
					onSuccess: async () => {
						await invalidateInvitations()
						toast.success('Invitation revoked')
					},
					onError: (error) =>
						reportActionError(error, 'Failed to revoke invitation', 'revoke_native_invitation'),
				},
				invitationId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UsersSettingsMessage.SucceededRevokeInvitation(),
				onFailure: (): Message => UsersSettingsMessage.FailedRevokeInvitation(),
			}),
		),
)

// `users.refetch()`: a failure lands in the query's error state.
const RefetchUsers = Command.make('app/administration/RefetchMembers', {}, () =>
	Effect.promise(() => {
		const { queryClient: api, authScope } = readApi()
		const key = api.auth.admin.users.list.queryOptions({ input: {} }).queryKey
		return readQueryClient().refetchQueries({ queryKey: [...key, authScope], exact: true })
	}).pipe(Effect.as(Component.noop)),
)

// `invitations.refetch()`.
const RefetchInvitations = Command.make('app/administration/RefetchInvitations', {}, () =>
	Effect.promise(() => {
		const { queryClient: api, authScope } = readApi()
		const key = api.auth.admin.invitations.list.queryOptions({ input: {} }).queryKey
		return readQueryClient().refetchQueries({ queryKey: [...key, authScope], exact: true })
	}).pipe(Effect.as(Component.noop)),
)

const columnFiltersOf = (roleFilter: string, statusFilter: string) =>
	[
		{ id: 'role', value: roleFilter },
		{ id: 'status', value: statusFilter },
	].filter((filter) => filter.value !== 'all')

interface MemberDetailsInput<Msg> {
	readonly user: OrganizationMember
	readonly collectionEnabled: boolean
	readonly sessions?: number[] | undefined
	readonly comments?: number[] | undefined
	readonly statsLoading: boolean
	readonly onClose: Msg
	readonly onChangeRole: Msg
	readonly onReactivate: Msg
	readonly onSetMetricsAdvanced: (enabled: boolean) => Msg
	readonly onDeactivate: Msg
	readonly onRemove: Msg
	readonly pending: {
		readonly role: boolean
		readonly reactivate: boolean
		readonly deactivate: boolean
		readonly remove: boolean
		readonly metrics: boolean
	}
}

// The `MemberDetails` card of the React page.
const MemberDetails = <Msg>(h: Html.H<Msg>, input: MemberDetailsInput<NoInfer<Msg>>) => {
	const { user, pending } = input
	return Card(h, { class: 'p-4' }).children(
		CardHeader(h).children(
			h.div
				.class('flex items-center justify-between')
				.children(
					CardTitle(h).children('User Details'),
					Button(h, { variant: 'ghost', size: 'sm' }).on('click', input.onClose).children('Close'),
				),
		),
		CardContent(h, { class: 'space-y-6' }).children(
			MemberDetailsProfile(h, { user }),
			MemberDetailsInformation(h, {
				user,
				statsLoading: input.statsLoading,
				sessions: sumActivity(input.sessions),
				comments: sumActivity(input.comments),
				activeWeeks: (input.sessions ?? []).filter((value) => value > 0).length,
				rolePending: pending.role,
				onChangeRole: input.onChangeRole,
			}),
			input.collectionEnabled
				? h.div.class('space-y-1').children(
						h.div.class('flex items-center justify-between').children(
							Label(h, { class: 'text-sm font-medium' }).children('Advanced metrics'),
							Switch(h, {
								checked: user.metricsAdvancedEnabled,
								onCheckedChange: input.onSetMetricsAdvanced,
								disabled: pending.metrics,
							}),
						),
						h.p
							.class('text-sm text-muted-foreground')
							.children(
								"Collect this member's commit and pull request activity for Advanced Metrics. No source code is collected. Changes take effect the next time their daemon starts or runs a session.",
							),
					)
				: null,
			MemberLifecycleActions(h, {
				inactive: user.status === 'inactive',
				reactivatePending: pending.reactivate,
				deactivatePending: pending.deactivate,
				removePending: pending.remove,
				onReactivate: input.onReactivate,
				onDeactivate: input.onDeactivate,
				onRemove: input.onRemove,
			}),
		),
	)
}

// The organization members page. Draw it as `UsersSettings(h, { key?, props: { selectedUserId }, onEmit: { RequestedSelectedUser: ({ userId }) => msg } })`.
export const UsersSettings = Html.component({
	name: 'UsersSettings',
	props: UsersSettingsProps,
	model: Schema.Struct({
		sorting: Schema.Array(Schema.Struct({ id: Schema.String, desc: Schema.Boolean })),
		roleFilter: Schema.String,
		statusFilter: Schema.String,
		globalFilter: Schema.String,
		destructiveAction: Schema.NullOr(DestructiveUserAction),
		inviteOpen: Schema.Boolean,
		// `${authScope.userId}:${authScope.organizationId}`, which keyed the invitation dialog.
		scopeKey: Schema.String,
		commitTrackingEnabled: Schema.Boolean,
		prTrackingEnabled: Schema.Boolean,
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		users: Schema.NullOr(opaque<QueryObserverResult<UserList>>()),
		invitations: Schema.NullOr(opaque<QueryObserverResult<InvitationList>>()),
		sessionStats: Schema.NullOr(opaque<QueryObserverResult<SessionStats>>()),
		commentStats: Schema.NullOr(opaque<QueryObserverResult<CommentStats>>()),
		// `isPending` of each mutation.
		isUpdatingRole: Schema.Boolean,
		isRemoving: Schema.Boolean,
		isDeactivating: Schema.Boolean,
		isReactivating: Schema.Boolean,
		isSettingMetrics: Schema.Boolean,
		isRevoking: Schema.Boolean,
	}),
	message: UsersSettingsMessage,
	events: UsersSettingsEvents,
	restore: false,
}).make({
	init: () => ({
		sorting: [],
		roleFilter: 'all',
		statusFilter: 'all',
		globalFilter: '',
		destructiveAction: null,
		inviteOpen: false,
		scopeKey: '',
		commitTrackingEnabled: false,
		prTrackingEnabled: false,
		users: null,
		invitations: null,
		sessionStats: null,
		commentStats: null,
		isUpdatingRole: false,
		isRemoving: false,
		isDeactivating: false,
		isReactivating: false,
		isSettingMetrics: false,
		isRevoking: false,
	}),
	update: {
		ChangedScope: ($, { scopeKey }) => $.evolve({ scopeKey }),
		ChangedUserInfo: ($, { commitTrackingEnabled, prTrackingEnabled }) =>
			$.evolve({ commitTrackingEnabled, prTrackingEnabled }),
		ChangedUsers: ($, { users }) => $.evolve({ users }),
		ChangedInvitations: ($, { invitations }) => $.evolve({ invitations }),
		ChangedSessionStats: ($, { sessionStats }) => $.evolve({ sessionStats }),
		ChangedCommentStats: ($, { commentStats }) => $.evolve({ commentStats }),
		UpdatedGlobalFilter: ($, { value }) => $.evolve({ globalFilter: value }),
		PickedRoleFilter: ($, { value }) => $.evolve({ roleFilter: value }),
		PickedStatusFilter: ($, { value }) => $.evolve({ statusFilter: value }),
		// `column.toggleSorting(column.getIsSorted() === 'asc')`: one column sorts at a time.
		ClickedSortJoined: ($, { descending }) => $.evolve({ sorting: [{ id: 'createdAt', desc: descending }] }),
		ClickedSelectMember: ($, { userId }) => $.emit(UsersSettingsEvents.RequestedSelectedUser({ userId })),
		ClickedCloseMemberDetails: ($) => $.emit(UsersSettingsEvents.RequestedSelectedUser({ userId: null })),
		ClickedChangeRole: ($, { userId, role }) =>
			$.evolve({ isUpdatingRole: true }).run(UpdateRole.make({ userId, role })),
		ClickedReactivate: ($, { userId }) => $.evolve({ isReactivating: true }).run(ReactivateUser.make({ userId })),
		ClickedRequestLifecycleAction: ($, { action, user }) => $.evolve({ destructiveAction: { type: action, user } }),
		ToggledMetricsAdvanced: ($, { userId, enabled }) =>
			$.evolve({ isSettingMetrics: true }).run(SetMetricsAdvanced.make({ userId, enabled })),
		ClickedConfirmLifecycleAction: ($, { action, userId }) =>
			action === 'deactivate'
				? $.evolve({ isDeactivating: true }).run(DeactivateUser.make({ userId }))
				: $.evolve({ isRemoving: true }).run(RemoveUser.make({ userId })),
		RequestedCloseLifecycleDialog: ($) => $.evolve({ destructiveAction: null }),
		ClickedInvite: ($) => $.evolve({ inviteOpen: true }),
		RequestedCloseInvitationDialog: ($) => $.evolve({ inviteOpen: false }),
		ClickedRetryUsers: ($) => $.run(RefetchUsers.make({})),
		ClickedRetryInvitations: ($) => $.run(RefetchInvitations.make({})),
		ClickedRevokeInvitation: ($, { invitationId }) =>
			$.evolve({ isRevoking: true }).run(RevokeInvitation.make({ invitationId })),
		SucceededUpdateRole: ($) => $.evolve({ isUpdatingRole: false }),
		FailedUpdateRole: ($) => $.evolve({ isUpdatingRole: false }),
		SucceededRemoveUser: ($) => $.evolve({ isRemoving: false, destructiveAction: null }),
		FailedRemoveUser: ($) => $.evolve({ isRemoving: false }),
		SucceededDeactivateUser: ($) => $.evolve({ isDeactivating: false, destructiveAction: null }),
		FailedDeactivateUser: ($) => $.evolve({ isDeactivating: false }),
		SucceededReactivateUser: ($) => $.evolve({ isReactivating: false }),
		FailedReactivateUser: ($) => $.evolve({ isReactivating: false }),
		SucceededSetMetricsAdvanced: ($) => $.evolve({ isSettingMetrics: false }),
		FailedSetMetricsAdvanced: ($) => $.evolve({ isSettingMetrics: false }),
		SucceededRevokeInvitation: ($) => $.evolve({ isRevoking: false }),
		FailedRevokeInvitation: ($) => $.evolve({ isRevoking: false }),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'scope',
			bridgeStream(ApiBridge).pipe(
				Stream.map(({ authScope }) => `${authScope.userId}:${authScope.organizationId}`),
				Stream.changes,
				Stream.map((scopeKey) => UsersSettingsMessage.ChangedScope({ scopeKey })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(
				Stream.map(({ commitTrackingEnabled, prTrackingEnabled }) =>
					UsersSettingsMessage.ChangedUserInfo({ commitTrackingEnabled, prTrackingEnabled }),
				),
			),
		),
		Subscription.make(
			'users',
			apiQueryStream((api) => {
				const options = api.queryClient.auth.admin.users.list.queryOptions({ input: {} })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope),
					refetchInterval: 60_000,
				}
			}).pipe(Stream.map((users) => UsersSettingsMessage.ChangedUsers({ users }))),
		),
		Subscription.make(
			'invitations',
			apiQueryStream((api) => {
				const options = api.queryClient.auth.admin.invitations.list.queryOptions({ input: {} })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope),
					refetchInterval: 30_000,
				}
			}).pipe(Stream.map((invitations) => UsersSettingsMessage.ChangedInvitations({ invitations }))),
		),
		Subscription.make('session-stats', [Boolean(props.selectedUserId)], ([hasSelection]) =>
			apiQueryStream((api) => {
				const statsInput = { weeks: 8, timezoneOffset: new Date().getTimezoneOffset(), limit: 25 }
				const options = api.queryClient.metrics.activeUsersSessions.queryOptions({ input: statsInput })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope) && hasSelection,
				}
			}).pipe(Stream.map((sessionStats) => UsersSettingsMessage.ChangedSessionStats({ sessionStats }))),
		),
		Subscription.make('comment-stats', [Boolean(props.selectedUserId)], ([hasSelection]) =>
			apiQueryStream((api) => {
				const statsInput = { weeks: 8, timezoneOffset: new Date().getTimezoneOffset(), limit: 25 }
				const options = api.queryClient.metrics.activeUsersComments.queryOptions({ input: statsInput })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope) && hasSelection,
				}
			}).pipe(Stream.map((commentStats) => UsersSettingsMessage.ChangedCommentStats({ commentStats }))),
		),
		// `HotkeyScopeBoundary scope isActive rootScopeDisabled` around the lifecycle dialog.
		model.destructiveAction !== null &&
			Subscription.make(
				'member-dialog-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.ADMIN_MEMBER_DIALOG,
					rootScopeDisabled: true,
					componentName: 'AdminMemberLifecycleDialog',
				}),
			),
	],
	view: (h, model) => {
		const { users, invitations, sessionStats, commentStats, destructiveAction } = model
		const userRows = users?.data?.users ?? []
		const selectedUser = findSelectedMember(userRows, h.props.selectedUserId)
		const collectionEnabled = model.commitTrackingEnabled || model.prTrackingEnabled
		const sessions = sessionStats?.data?.users.find((entry) => entry.userId === selectedUser?.id)?.values
		const comments = commentStats?.data?.users.find((entry) => entry.userId === selectedUser?.id)?.values

		const columns = createOrganizationMemberColumns<Message>({
			onSelect: (user) => UsersSettingsMessage.ClickedSelectMember({ userId: user.id }),
			onChangeRole: (user) => UsersSettingsMessage.ClickedChangeRole({ userId: user.id, role: user.role }),
			onReactivate: (user) => UsersSettingsMessage.ClickedReactivate({ userId: user.id }),
			onRequestLifecycleAction: (action, user) =>
				UsersSettingsMessage.ClickedRequestLifecycleAction({ action, user }),
			onSortJoined: (descending) => UsersSettingsMessage.ClickedSortJoined({ descending }),
			rolePending: model.isUpdatingRole,
			reactivatePending: model.isReactivating,
			deactivatePending: model.isDeactivating,
			removePending: model.isRemoving,
			metricsAdvanced: collectionEnabled
				? {
						onToggle: (user, enabled) =>
							UsersSettingsMessage.ToggledMetricsAdvanced({ userId: user.id, enabled }),
						pending: model.isSettingMetrics,
					}
				: undefined,
		})

		const usersBody = () =>
			users?.isError
				? h.div
						.class('space-y-3 py-12 text-center text-sm text-muted-foreground')
						.attr('role', 'alert')
						.children(
							h.p.children('Unable to load organization members.'),
							Button(h, { variant: 'outline', size: 'sm' })
								.on('click', UsersSettingsMessage.ClickedRetryUsers())
								.children('Retry'),
						)
				: DataTable(h, {
						columns,
						data: [...userRows],
						sorting: [...model.sorting],
						columnFilters: columnFiltersOf(model.roleFilter, model.statusFilter),
						globalFilter: model.globalFilter,
						isLoading: users === null || users.isLoading,
					})

		// Both selects draw their popups inside the filter row, before their triggers.
		const filterRow = Select(h, {
			key: 'role-filter',
			props: { items: ROLE_ITEMS, value: model.roleFilter, placeholder: 'Filter by role' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => UsersSettingsMessage.PickedRoleFilter({ value }),
			},
			view: (roleSelect) =>
				Select(h, {
					key: 'status-filter',
					props: { items: STATUS_ITEMS, value: model.statusFilter, placeholder: 'Filter by status' },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => UsersSettingsMessage.PickedStatusFilter({ value }),
					},
					view: (statusSelect) =>
						h.div.class('flex flex-col gap-2 sm:flex-row').children(
							Input(h, { class: 'flex-1 sm:max-w-sm' })
								.attr('placeholder', 'Search users...')
								.value(model.globalFilter)
								.on('input', ({ value }) => UsersSettingsMessage.UpdatedGlobalFilter({ value })),
							SelectContent(h, roleSelect, {
								children: ROLE_ITEMS.map((item) =>
									SelectItem(h, roleSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, roleSelect, {
								class: 'w-full sm:w-[160px]',
								children: [SelectValue(h, roleSelect)],
							}),
							SelectContent(h, statusSelect, {
								children: STATUS_ITEMS.map((item) =>
									SelectItem(h, statusSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, statusSelect, {
								class: 'w-full sm:w-[160px]',
								children: [SelectValue(h, statusSelect)],
							}),
							Button(h, { class: 'sm:ml-auto' })
								.on('click', UsersSettingsMessage.ClickedInvite())
								.children(Icon(h, 'UserPlus', UserPlus, { class: 'h-4 w-4' }), 'Invite User'),
						),
				}),
		})

		return h.div.class('space-y-6').children(
			h.div.class('grid grid-cols-1 gap-6 xl:grid-cols-3').children(
				Card(h, { class: selectedUser ? 'p-4 xl:col-span-2' : 'p-4 xl:col-span-3' }).children(
					CardHeader(h).children(
						CardTitle(h).children('Organization Members'),
						CardDescription(h).children('View and manage active and inactive members in your organization'),
					),
					CardContent(h, { class: 'space-y-4' }).children(filterRow, usersBody()),
				),
				selectedUser
					? MemberDetails(h, {
							user: selectedUser,
							collectionEnabled,
							sessions,
							comments,
							statsLoading:
								sessionStats === null ||
								sessionStats.isLoading ||
								commentStats === null ||
								commentStats.isLoading,
							onClose: UsersSettingsMessage.ClickedCloseMemberDetails(),
							onChangeRole: UsersSettingsMessage.ClickedChangeRole({
								userId: selectedUser.id,
								role: selectedUser.role,
							}),
							onReactivate: UsersSettingsMessage.ClickedReactivate({ userId: selectedUser.id }),
							onSetMetricsAdvanced: (enabled) =>
								UsersSettingsMessage.ToggledMetricsAdvanced({ userId: selectedUser.id, enabled }),
							onDeactivate: UsersSettingsMessage.ClickedRequestLifecycleAction({
								action: 'deactivate',
								user: selectedUser,
							}),
							onRemove: UsersSettingsMessage.ClickedRequestLifecycleAction({
								action: 'remove',
								user: selectedUser,
							}),
							pending: {
								role: model.isUpdatingRole,
								reactivate: model.isReactivating,
								deactivate: model.isDeactivating,
								remove: model.isRemoving,
								metrics: model.isSettingMetrics,
							},
						})
					: null,
			),
			InvitationsTable(h, {
				props: {
					invitations: invitations?.data?.invitations ?? [],
					isLoading: invitations === null || invitations.isLoading,
					error: invitations?.error,
					isRevokePending: model.isRevoking,
				},
				onEmit: {
					RequestedRetry: () => UsersSettingsMessage.ClickedRetryInvitations(),
					RequestedRevoke: ({ invitationId }) =>
						UsersSettingsMessage.ClickedRevokeInvitation({ invitationId }),
					RequestedOpenInviteDialog: () => UsersSettingsMessage.ClickedInvite(),
				},
			}),
			model.inviteOpen
				? InvitationDialog(h, {
						key: `${model.scopeKey}:users`,
						props: { open: true },
						onEmit: { RequestedClose: () => UsersSettingsMessage.RequestedCloseInvitationDialog() },
					})
				: null,
			destructiveAction === null
				? null
				: MemberLifecycleConfirmationDialog(h, {
						action: destructiveAction.type,
						email: destructiveAction.user.email,
						open: true,
						pending: model.isDeactivating || model.isRemoving,
						onClose: UsersSettingsMessage.RequestedCloseLifecycleDialog(),
						onConfirm: UsersSettingsMessage.ClickedConfirmLifecycleAction({
							action: destructiveAction.type,
							userId: destructiveAction.user.id,
						}),
					}),
		)
	},
})
