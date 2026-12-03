import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { AccessRequestItem, AccessRequestStatus } from '@humanlayer/ui/administration/AccessRequestQueue.ui'
import { AccessRequestQueue } from '@humanlayer/ui/administration/AccessRequestQueue.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

type AccessRequestList = RiptideApiOutputs['auth']['admin']['accessRequests']['list']
type UnreadCount = RiptideApiOutputs['auth']['admin']['accessRequests']['unreadCount']

const Status = Schema.Literals(['pending', 'archived'])

export const AccessRequestsTableEvents = UiSchema.TaggedEnum({
	// `onOpenInviteDialog(email)`.
	RequestedOpenInviteDialog: { email: Schema.String },
})

const AccessRequestsTableMessage = UiSchema.TaggedEnum({
	ChangedList: { list: opaque<QueryObserverResult<AccessRequestList>>() },
	ChangedPendingCount: { pendingCount: opaque<QueryObserverResult<UnreadCount>>() },
	ChangedArchivedList: { archivedList: opaque<QueryObserverResult<AccessRequestList>>() },
	SelectedStatus: { status: Status },
	ClickedRetry: {},
	ClickedInvite: { email: Schema.String },
	ClickedArchive: { requestId: Schema.String },
	FinishedArchive: {},
})

// `archive.mutate(requestId)`.
const ArchiveAccessRequest = Command.make(
	'cloud/access-requests-table/ArchiveAccessRequest',
	{ args: { requestId: Schema.String } },
	({ requestId }) =>
		Effect.suspend(() => {
			const { client, queryClient: api } = readApi()
			const cache = readQueryClient()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.accessRequests.archive({ requestId: id }),
					onSuccess: async () => {
						toast.success('Request archived')
						await Promise.all([
							cache.invalidateQueries({ queryKey: api.auth.admin.accessRequests.list.key() }),
							cache.invalidateQueries({ queryKey: api.auth.admin.accessRequests.unreadCount.key() }),
						])
					},
					onError: (error) => {
						if (!isDefinedError(error)) {
							Sentry.captureException(error, { tags: { action: 'archive_access_request' } })
						}
						toast.error('Failed to archive request')
					},
				},
				requestId,
			)
		}).pipe(
			Effect.match({
				onSuccess: () => AccessRequestsTableMessage.FinishedArchive(),
				onFailure: () => AccessRequestsTableMessage.FinishedArchive(),
			}),
		),
)

// `list.refetch()`: a failure lands in the query's error state.
const RefetchList = Command.make(
	'cloud/access-requests-table/RefetchList',
	{ args: { status: Status } },
	({ status }) =>
		Effect.promise(() => {
			const key = readApi().queryClient.auth.admin.accessRequests.list.queryOptions({
				input: { status },
			}).queryKey
			return readQueryClient().refetchQueries({ queryKey: key, exact: true })
		}).pipe(Effect.as(Component.noop)),
)

const isStatus = (status: AccessRequestStatus): status is typeof Status.Type =>
	status === 'pending' || status === 'archived'

// The access requests card of the admin page: `AccessRequestsTable(h, { onEmit: { RequestedOpenInviteDialog: ({ email }) => msg }, key? })`.
export const AccessRequestsTable = Html.component({
	name: 'AccessRequestsTable',
	model: Schema.Struct({
		status: Status,
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		list: Schema.NullOr(opaque<QueryObserverResult<AccessRequestList>>()),
		pendingCount: Schema.NullOr(opaque<QueryObserverResult<UnreadCount>>()),
		archivedList: Schema.NullOr(opaque<QueryObserverResult<AccessRequestList>>()),
		// `archive.isPending`.
		isArchiving: Schema.Boolean,
	}),
	message: AccessRequestsTableMessage,
	events: AccessRequestsTableEvents,
	restore: false,
}).make({
	init: () => ({ status: 'pending', list: null, pendingCount: null, archivedList: null, isArchiving: false }),
	update: {
		ChangedList: ($, { list }) => $.evolve({ list }),
		ChangedPendingCount: ($, { pendingCount }) => $.evolve({ pendingCount }),
		ChangedArchivedList: ($, { archivedList }) => $.evolve({ archivedList }),
		// A new status is a new query: the old result is not the new list's.
		SelectedStatus: ($, { status }) => (status === $.model.status ? $.model : $.evolve({ status, list: null })),
		ClickedRetry: ($) => $.run(RefetchList.make({ status: $.model.status })),
		ClickedInvite: ($, { email }) => $.emit(AccessRequestsTableEvents.RequestedOpenInviteDialog({ email })),
		ClickedArchive: ($, { requestId }) =>
			$.evolve({ isArchiving: true }).run(ArchiveAccessRequest.make({ requestId })),
		FinishedArchive: ($) => $.evolve({ isArchiving: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make('access-requests-list', [model.status], ([status]) =>
			apiQueryStream(({ queryClient }) => ({
				...queryClient.auth.admin.accessRequests.list.queryOptions({ input: { status } }),
				refetchOnWindowFocus: true,
			})).pipe(Stream.map((list) => AccessRequestsTableMessage.ChangedList({ list }))),
		),
		Subscription.make(
			'access-requests-pending-count',
			apiQueryStream(({ queryClient }) => ({
				...queryClient.auth.admin.accessRequests.unreadCount.queryOptions({ input: {} }),
				refetchOnWindowFocus: true,
			})).pipe(Stream.map((pendingCount) => AccessRequestsTableMessage.ChangedPendingCount({ pendingCount }))),
		),
		// The archived count is only read while another tab shows (`enabled: status !== 'archived'`).
		model.status !== 'archived' &&
			Subscription.make(
				'access-requests-archived-list',
				apiQueryStream(({ queryClient }) =>
					queryClient.auth.admin.accessRequests.list.queryOptions({ input: { status: 'archived' } }),
				).pipe(Stream.map((archivedList) => AccessRequestsTableMessage.ChangedArchivedList({ archivedList }))),
			),
	],
	view: (h, model) => {
		const { status, list, pendingCount, archivedList } = model

		const renderArtifact = (request: AccessRequestItem) => [
			request.artifactId
				? h.a
						.attr('href', `/artifacts/${request.artifactId}`)
						.class('text-primary hover:underline')
						.children(request.artifactTitle)
				: h.span.class('text-muted-foreground').children(request.artifactTitle),
		]

		const renderPendingActions = (request: AccessRequestItem) => [
			h.div.class('flex gap-2').children(
				Button(h, { size: 'sm' })
					.on('click', AccessRequestsTableMessage.ClickedInvite({ email: request.requesterEmail }))
					.children('Invite'),
				Button(h, { size: 'sm', variant: 'outline' })
					.disabled(model.isArchiving)
					.on('click', AccessRequestsTableMessage.ClickedArchive({ requestId: request.id }))
					.children('Archive'),
			),
		]

		return Card(h, { class: 'p-4' }).children(
			CardHeader(h).children(
				CardTitle(h).children('Access Requests'),
				CardDescription(h).children('Review and invite users who requested access'),
			),
			CardContent(h).children(
				AccessRequestQueue(h, {
					status,
					onStatusChange: (next) =>
						isStatus(next) ? AccessRequestsTableMessage.SelectedStatus({ status: next }) : undefined,
					requests: list?.data ?? [],
					pendingCount: pendingCount?.data?.count,
					archivedCount: status === 'archived' ? list?.data?.length : archivedList?.data?.length,
					isLoading: list === null || list.isLoading,
					error: list?.error,
					onRetry: () => AccessRequestsTableMessage.ClickedRetry(),
					renderArtifact,
					renderPendingActions,
				}),
			),
		)
	},
})
