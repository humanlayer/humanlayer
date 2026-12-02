import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { getNextEditableRole, type OrganizationMember } from '@humanlayer/ui/administration/member'
import {
	MemberDetailsInformation,
	MemberDetailsProfile,
	MemberLifecycleActions,
} from '@humanlayer/ui/administration/members/MemberDetailsSections.ui'
import { MemberLifecycleConfirmationDialog } from '@humanlayer/ui/administration/members/MemberLifecycleConfirmationDialog.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

type SessionStats = RiptideApiOutputs['metrics']['activeUsersSessions']
type CommentStats = RiptideApiOutputs['metrics']['activeUsersComments']

const LifecycleAction = Schema.Literals(['deactivate', 'remove'])

// `onClose()`.
export const UserDetailsEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
})

const UserDetailsMessage = UiSchema.TaggedEnum({
	ChangedSessionStats: { sessionStats: opaque<QueryObserverResult<SessionStats>>() },
	ChangedCommentStats: { commentStats: opaque<QueryObserverResult<CommentStats>>() },
	ChangedCollectionEnabled: { collectionEnabled: Schema.Boolean },
	ClickedClose: {},
	ClickedChangeRole: {},
	ClickedReactivate: {},
	ClickedRequestLifecycleAction: { action: LifecycleAction },
	ToggledMetricsAdvanced: { enabled: Schema.Boolean },
	ClickedConfirmLifecycleAction: {},
	RequestedCloseLifecycleDialog: {},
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
type Message = typeof UserDetailsMessage.Type

const captureUserActionError = (error: unknown, fallback: string, action: string): void => {
	Sentry.captureException(error instanceof Error ? error : new Error(fallback), { tags: { action } })
	toast.error(error instanceof Error ? error.message : fallback)
}

const sumActivity = (values?: number[]): number => (values ?? []).reduce((total, value) => total + value, 0)

const statsInput = () => ({ weeks: 8, timezoneOffset: new Date().getTimezoneOffset(), limit: 25 })

const invalidate = () => {
	const { queryClient: api } = readApi()
	return readQueryClient().invalidateQueries({ queryKey: api.auth.admin.users.list.key({}) })
}

// `updateRole.mutate(roleSlug)`.
const UpdateRole = Command.make(
	'cloud/user-details/UpdateRole',
	{ args: { userId: Schema.String, role: Schema.String } },
	({ userId, role }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (roleSlug: 'admin' | 'member') =>
						client.auth.admin.users.updateRole({ userId, roleSlug }),
					onSuccess: async () => {
						toast.success('User role updated successfully')
						await invalidate()
					},
					onError: (error) => captureUserActionError(error, 'Failed to update role', 'update_user_role'),
				},
				getNextEditableRole(role),
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UserDetailsMessage.FinishedUpdateRole(),
				onFailure: (): Message => UserDetailsMessage.FinishedUpdateRole(),
			}),
		),
)

// `remove.mutate()`: the mutation, then `FinishRemoveUser` for what its `onSuccess` did after the dialog closed.
const RemoveUser = Command.make('cloud/user-details/RemoveUser', { args: { userId: Schema.String } }, ({ userId }) =>
	Effect.suspend(() => {
		const { client } = readApi()
		return mutate(
			{
				mutationFn: () => client.auth.admin.users.remove({ userId }),
				onError: (error) => captureUserActionError(error, 'Failed to remove user', 'remove_user'),
			},
			undefined,
		)
	}).pipe(
		Effect.match({
			onSuccess: (): Message => UserDetailsMessage.RemovedUser(),
			onFailure: (): Message => UserDetailsMessage.FailedRemoveUser(),
		}),
	),
)

const FinishRemoveUser = Command.make('cloud/user-details/FinishRemoveUser', {}, () =>
	Effect.sync(() => toast.success('User removed from organization')).pipe(
		Effect.andThen(Effect.promise(invalidate)),
		Effect.as(UserDetailsMessage.FinishedRemoveUser()),
	),
)

// `deactivate.mutate()`.
const DeactivateUser = Command.make(
	'cloud/user-details/DeactivateUser',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: () => client.auth.admin.users.deactivate({ userId }),
					onError: (error) => captureUserActionError(error, 'Failed to deactivate user', 'deactivate_user'),
				},
				undefined,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UserDetailsMessage.DeactivatedUser(),
				onFailure: (): Message => UserDetailsMessage.FailedDeactivateUser(),
			}),
		),
)

const FinishDeactivateUser = Command.make('cloud/user-details/FinishDeactivateUser', {}, () =>
	Effect.sync(() => toast.success('User deactivated')).pipe(
		Effect.andThen(Effect.promise(invalidate)),
		Effect.as(UserDetailsMessage.FinishedDeactivateUser()),
	),
)

// `reactivate.mutate()`.
const ReactivateUser = Command.make(
	'cloud/user-details/ReactivateUser',
	{ args: { userId: Schema.String } },
	({ userId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: () => client.auth.admin.users.reactivate({ userId }),
					onSuccess: async () => {
						toast.success('User reactivated')
						await invalidate()
					},
					onError: (error) => captureUserActionError(error, 'Failed to reactivate user', 'reactivate_user'),
				},
				undefined,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UserDetailsMessage.FinishedReactivateUser(),
				onFailure: (): Message => UserDetailsMessage.FinishedReactivateUser(),
			}),
		),
)

// `setMetricsAdvanced.mutate(enabled)`.
const SetMetricsAdvanced = Command.make(
	'cloud/user-details/SetMetricsAdvanced',
	{ args: { userId: Schema.String, enabled: Schema.Boolean } },
	(input) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (enabled: boolean) =>
						client.auth.admin.users.setMetricsAdvancedEnabled({ userId: input.userId, enabled }),
					onSuccess: async (result) => {
						toast.success(
							result.metricsAdvancedEnabled ? 'Advanced metrics enabled' : 'Advanced metrics disabled',
						)
						await invalidate()
					},
					onError: (error) =>
						captureUserActionError(error, 'Failed to update advanced metrics', 'set_metrics_advanced'),
				},
				input.enabled,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => UserDetailsMessage.FinishedSetMetricsAdvanced(),
				onFailure: (): Message => UserDetailsMessage.FinishedSetMetricsAdvanced(),
			}),
		),
)

// The member details card: `UserDetails(h, { key?, props: { user }, onEmit: { RequestedClose: () => msg } })`.
export const UserDetails = Html.component({
	name: 'CloudUserDetails',
	props: Schema.Struct({ user: opaque<OrganizationMember>() }),
	model: Schema.Struct({
		confirmation: Schema.NullOr(LifecycleAction),
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		sessionStats: Schema.NullOr(opaque<QueryObserverResult<SessionStats>>()),
		commentStats: Schema.NullOr(opaque<QueryObserverResult<CommentStats>>()),
		// `commitTrackingEnabled || prTrackingEnabled`.
		collectionEnabled: Schema.Boolean,
		// `isPending` of each mutation.
		isUpdatingRole: Schema.Boolean,
		isRemoving: Schema.Boolean,
		isDeactivating: Schema.Boolean,
		isReactivating: Schema.Boolean,
		isSettingMetrics: Schema.Boolean,
	}),
	message: UserDetailsMessage,
	events: UserDetailsEvents,
	restore: false,
}).make({
	init: () => ({
		confirmation: null,
		sessionStats: null,
		commentStats: null,
		collectionEnabled: false,
		isUpdatingRole: false,
		isRemoving: false,
		isDeactivating: false,
		isReactivating: false,
		isSettingMetrics: false,
	}),
	update: {
		ChangedSessionStats: ($, { sessionStats }) => $.evolve({ sessionStats }),
		ChangedCommentStats: ($, { commentStats }) => $.evolve({ commentStats }),
		ChangedCollectionEnabled: ($, { collectionEnabled }) => $.evolve({ collectionEnabled }),
		ClickedClose: ($) => $.emit(UserDetailsEvents.RequestedClose()),
		ClickedChangeRole: ($) =>
			$.evolve({ isUpdatingRole: true }).run(
				UpdateRole.make({ userId: $.props.user.id, role: $.props.user.role }),
			),
		ClickedReactivate: ($) =>
			$.evolve({ isReactivating: true }).run(ReactivateUser.make({ userId: $.props.user.id })),
		ClickedRequestLifecycleAction: ($, { action }) => $.evolve({ confirmation: action }),
		ToggledMetricsAdvanced: ($, { enabled }) =>
			$.evolve({ isSettingMetrics: true }).run(SetMetricsAdvanced.make({ userId: $.props.user.id, enabled })),
		ClickedConfirmLifecycleAction: ($) =>
			$.model.confirmation === 'deactivate'
				? $.evolve({ isDeactivating: true }).run(DeactivateUser.make({ userId: $.props.user.id }))
				: $.evolve({ isRemoving: true }).run(RemoveUser.make({ userId: $.props.user.id })),
		RequestedCloseLifecycleDialog: ($) => $.evolve({ confirmation: null }),
		FinishedUpdateRole: ($) => $.evolve({ isUpdatingRole: false }),
		RemovedUser: ($) => $.evolve({ confirmation: null }).run(FinishRemoveUser.make({})),
		FinishedRemoveUser: ($) => $.evolve({ isRemoving: false }).emit(UserDetailsEvents.RequestedClose()),
		FailedRemoveUser: ($) => $.evolve({ isRemoving: false }),
		DeactivatedUser: ($) => $.evolve({ confirmation: null }).run(FinishDeactivateUser.make({})),
		FinishedDeactivateUser: ($) => $.evolve({ isDeactivating: false }),
		FailedDeactivateUser: ($) => $.evolve({ isDeactivating: false }),
		FinishedReactivateUser: ($) => $.evolve({ isReactivating: false }),
		FinishedSetMetricsAdvanced: ($) => $.evolve({ isSettingMetrics: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'user-details-sessions',
			apiQueryStream(({ queryClient }) =>
				queryClient.metrics.activeUsersSessions.queryOptions({ input: statsInput() }),
			).pipe(Stream.map((sessionStats) => UserDetailsMessage.ChangedSessionStats({ sessionStats }))),
		),
		Subscription.make(
			'user-details-comments',
			apiQueryStream(({ queryClient }) =>
				queryClient.metrics.activeUsersComments.queryOptions({ input: statsInput() }),
			).pipe(Stream.map((commentStats) => UserDetailsMessage.ChangedCommentStats({ commentStats }))),
		),
		// Gated on COLLECTION, not the dashboard display flag: see the same gate in UsersTable.
		Subscription.make(
			'user-details-user-info',
			userInfoStream().pipe(
				Stream.map(
					({ commitTrackingEnabled, prTrackingEnabled }) => commitTrackingEnabled || prTrackingEnabled,
				),
				Stream.changes,
				Stream.map((collectionEnabled) => UserDetailsMessage.ChangedCollectionEnabled({ collectionEnabled })),
			),
		),
	],
	view: (h, model) => {
		const { user } = h.props
		const { sessionStats, commentStats, confirmation } = model
		const sessions = sessionStats?.data?.users.find((entry) => entry.userId === user.id)?.values
		const comments = commentStats?.data?.users.find((entry) => entry.userId === user.id)?.values
		const confirmationPending = confirmation === 'deactivate' ? model.isDeactivating : model.isRemoving

		// The confirmation is a top-layer dialog: React drew it beside the card, a component draws one node, so it sits last inside the card.
		return Card(h, { class: 'p-4' }).children(
			CardHeader(h).children(
				h.div
					.class('flex items-center justify-between')
					.children(
						CardTitle(h).children('User Details'),
						Button(h, { variant: 'ghost', size: 'sm' })
							.on('click', UserDetailsMessage.ClickedClose())
							.children('Close'),
					),
			),
			CardContent(h, { class: 'space-y-6' }).children(
				MemberDetailsProfile(h, { user }),
				MemberDetailsInformation(h, {
					user,
					statsLoading:
						sessionStats === null ||
						sessionStats.isLoading ||
						commentStats === null ||
						commentStats.isLoading,
					sessions: sumActivity(sessions),
					comments: sumActivity(comments),
					activeWeeks: (sessions ?? []).filter((value) => value > 0).length,
					rolePending: model.isUpdatingRole,
					onChangeRole: UserDetailsMessage.ClickedChangeRole(),
				}),
				model.collectionEnabled
					? h.div.class('space-y-1').children(
							h.div.class('flex items-center justify-between').children(
								Label(h, { class: 'text-sm font-medium' }).children('Advanced metrics'),
								Switch(h, {
									checked: user.metricsAdvancedEnabled,
									onCheckedChange: (enabled) =>
										UserDetailsMessage.ToggledMetricsAdvanced({ enabled }),
									disabled: model.isSettingMetrics,
								}),
							),
							h.p
								.class('text-sm text-muted-foreground')
								.children(
									"Collect this member's commit and pull request activity for the Advanced Metrics dashboards. No source code is ever collected — diffs never leave their machine. Commits attributed to an agent report the message and changed file paths; commits with no agent attribution are stripped to the sha, repo, timestamp and line counts before sending. Changes take effect the next time their daemon starts or runs a session, and within a day either way.",
								),
						)
					: null,
				MemberLifecycleActions(h, {
					inactive: user.status === 'inactive',
					reactivatePending: model.isReactivating,
					deactivatePending: model.isDeactivating,
					removePending: model.isRemoving,
					onReactivate: UserDetailsMessage.ClickedReactivate(),
					onDeactivate: UserDetailsMessage.ClickedRequestLifecycleAction({ action: 'deactivate' }),
					onRemove: UserDetailsMessage.ClickedRequestLifecycleAction({ action: 'remove' }),
				}),
			),
			confirmation === null
				? null
				: MemberLifecycleConfirmationDialog(h, {
						action: confirmation,
						email: user.email,
						open: true,
						pending: confirmationPending,
						onClose: UserDetailsMessage.RequestedCloseLifecycleDialog(),
						onConfirm: UserDetailsMessage.ClickedConfirmLifecycleAction(),
					}),
		)
	},
})
