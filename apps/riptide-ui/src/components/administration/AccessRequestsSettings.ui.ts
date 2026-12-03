import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { AccessRequestItem } from '@humanlayer/ui/administration/AccessRequestQueue.ui'
import { AccessRequestQueue } from '@humanlayer/ui/administration/AccessRequestQueue.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { InvitationDialog } from '@/components/administration/InvitationDialog.ui'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { openCloudUrl } from '@/lib/url-opener'
import { getArtifactCloudUrl } from '@/utils/artifact-links'

type AccessRequestList = RiptideApiOutputs['auth']['admin']['accessRequests']['list']
type UnreadCount = RiptideApiOutputs['auth']['admin']['accessRequests']['unreadCount']
type OrganizationSettings = RiptideApiOutputs['auth']['admin']['organizations']['settings']['get']

const Status = Schema.Literals(['pending', 'archived'])

const AccessRequestsSettingsMessage = UiSchema.TaggedEnum({
	ChangedScope: { scopeKey: Schema.String },
	ChangedList: { list: opaque<QueryObserverResult<AccessRequestList>>() },
	ChangedPendingCount: { pendingCount: opaque<QueryObserverResult<UnreadCount>>() },
	ChangedArchivedList: { archivedList: opaque<QueryObserverResult<AccessRequestList>>() },
	ChangedSettings: { settings: opaque<QueryObserverResult<OrganizationSettings>>() },
	SelectedStatus: { status: Status },
	ClickedRetryList: {},
	ClickedRetrySettings: {},
	ToggledAccessRequestsEnabled: { checked: Schema.Boolean },
	ClickedArtifact: { artifactId: Schema.String },
	ClickedInvite: { email: Schema.String },
	ClickedArchive: { requestId: Schema.String },
	RequestedCloseInvitationDialog: {},
	SucceededArchiveRequest: {},
	FailedArchiveRequest: {},
	SucceededUpdateSettings: {},
	FailedUpdateSettings: {},
})
type Message = typeof AccessRequestsSettingsMessage.Type

export const AccessRequestsSettingsProps = Schema.Struct({})

const isEnabled = (authScope: { readonly userId: string | null; readonly organizationId: string | null }) =>
	Boolean(authScope.userId && authScope.organizationId)

// The access request lists and the unread count, as the React page invalidated them after an archive.
const refreshRequests = () => {
	const { queryClient: api, authScope } = readApi()
	const cache = readQueryClient()
	const archivedKey = api.auth.admin.accessRequests.list.queryOptions({ input: { status: 'archived' } }).queryKey
	const pendingKey = api.auth.admin.accessRequests.list.queryOptions({ input: { status: 'pending' } }).queryKey
	const countKey = api.auth.admin.accessRequests.unreadCount.queryOptions({ input: {} }).queryKey
	return Promise.all([
		cache.invalidateQueries({ queryKey: [...pendingKey, authScope] }),
		cache.invalidateQueries({ queryKey: [...archivedKey, authScope] }),
		cache.invalidateQueries({ queryKey: [...countKey, authScope] }),
	])
}

// `archive.mutate(request.id)`.
const ArchiveAccessRequest = Command.make(
	'app/administration/ArchiveAccessRequest',
	{ args: { requestId: Schema.String } },
	({ requestId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{
					mutationFn: (id: string) => client.auth.admin.accessRequests.archive({ requestId: id }),
					onSuccess: async () => {
						await refreshRequests()
						toast.success('Request archived')
					},
					onError: (error) => {
						if (!isDefinedError(error)) {
							Sentry.captureException(error, { tags: { action: 'archive_native_access_request' } })
						}
						toast.error('Failed to archive request')
					},
				},
				requestId,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => AccessRequestsSettingsMessage.SucceededArchiveRequest(),
				onFailure: (): Message => AccessRequestsSettingsMessage.FailedArchiveRequest(),
			}),
		),
)

// `updateSettings.mutate(checked)`.
const UpdateAccessRequestSettings = Command.make(
	'app/administration/UpdateAccessRequestSettings',
	{ args: { accessRequestsEnabled: Schema.Boolean } },
	({ accessRequestsEnabled }) =>
		Effect.suspend(() => {
			const { client, queryClient: api, authScope } = readApi()
			return mutate(
				{
					mutationFn: (enabled: boolean) =>
						client.auth.admin.organizations.settings.set({ accessRequestsEnabled: enabled }),
					onSuccess: async () => {
						const key = api.auth.admin.organizations.settings.get.queryOptions({ input: {} }).queryKey
						await readQueryClient().invalidateQueries({ queryKey: [...key, authScope] })
						toast.success('Access request settings updated')
					},
					onError: (error) => {
						Sentry.captureException(error, { tags: { action: 'update_native_access_request_settings' } })
						toast.error('Failed to update access request settings')
					},
				},
				accessRequestsEnabled,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => AccessRequestsSettingsMessage.SucceededUpdateSettings(),
				onFailure: (): Message => AccessRequestsSettingsMessage.FailedUpdateSettings(),
			}),
		),
)

// `list.refetch()`: a failure lands in the query's error state.
const RefetchList = Command.make(
	'app/administration/RefetchAccessRequests',
	{ args: { status: Status } },
	({ status }) =>
		Effect.promise(() => {
			const { queryClient: api, authScope } = readApi()
			const key = api.auth.admin.accessRequests.list.queryOptions({ input: { status } }).queryKey
			return readQueryClient().refetchQueries({ queryKey: [...key, authScope], exact: true })
		}).pipe(Effect.as(Component.noop)),
)

// `settings.refetch()`.
const RefetchSettings = Command.make('app/administration/RefetchOrganizationSettings', {}, () =>
	Effect.promise(() => {
		const { queryClient: api, authScope } = readApi()
		const key = api.auth.admin.organizations.settings.get.queryOptions({ input: {} }).queryKey
		return readQueryClient().refetchQueries({ queryKey: [...key, authScope], exact: true })
	}).pipe(Effect.as(Component.noop)),
)

// `openCloudUrl(getArtifactCloudUrl(artifactId))`.
const OpenArtifact = Command.make(
	'app/administration/OpenAccessRequestArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		Effect.sync(() => {
			openCloudUrl(getArtifactCloudUrl(artifactId))
		}).pipe(Effect.as(Component.noop)),
)

// The settings page of the organization's access requests. No props: draw it as `AccessRequestsSettings(h, { key? })`.
export const AccessRequestsSettings = Html.component({
	name: 'AccessRequestsSettings',
	props: AccessRequestsSettingsProps,
	model: Schema.Struct({
		status: Status,
		inviteEmail: Schema.NullOr(Schema.String),
		// `${authScope.userId}:${authScope.organizationId}`, which keyed the invitation dialog.
		scopeKey: Schema.String,
		// `useQuery(...)`: null until the observer has reported, as the hook's first render had no data.
		list: Schema.NullOr(opaque<QueryObserverResult<AccessRequestList>>()),
		pendingCount: Schema.NullOr(opaque<QueryObserverResult<UnreadCount>>()),
		archivedList: Schema.NullOr(opaque<QueryObserverResult<AccessRequestList>>()),
		settings: Schema.NullOr(opaque<QueryObserverResult<OrganizationSettings>>()),
		// `isPending` of the archive and the settings mutations.
		isArchiving: Schema.Boolean,
		isUpdatingSettings: Schema.Boolean,
	}),
	message: AccessRequestsSettingsMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
}).make({
	init: () => ({
		status: 'pending',
		inviteEmail: null,
		scopeKey: '',
		list: null,
		pendingCount: null,
		archivedList: null,
		settings: null,
		isArchiving: false,
		isUpdatingSettings: false,
	}),
	update: {
		ChangedScope: ($, { scopeKey }) => $.evolve({ scopeKey }),
		ChangedList: ($, { list }) => $.evolve({ list }),
		ChangedPendingCount: ($, { pendingCount }) => $.evolve({ pendingCount }),
		ChangedArchivedList: ($, { archivedList }) => $.evolve({ archivedList }),
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		// A new status is a new query: the old result is not the new list's.
		SelectedStatus: ($, { status }) => (status === $.model.status ? $.model : $.evolve({ status, list: null })),
		ClickedRetryList: ($) => $.run(RefetchList.make({ status: $.model.status })),
		ClickedRetrySettings: ($) => $.run(RefetchSettings.make({})),
		ToggledAccessRequestsEnabled: ($, { checked }) =>
			$.evolve({ isUpdatingSettings: true }).run(
				UpdateAccessRequestSettings.make({ accessRequestsEnabled: checked }),
			),
		ClickedArtifact: ($, { artifactId }) => $.run(OpenArtifact.make({ artifactId })),
		ClickedInvite: ($, { email }) => $.evolve({ inviteEmail: email }),
		ClickedArchive: ($, { requestId }) =>
			$.evolve({ isArchiving: true }).run(ArchiveAccessRequest.make({ requestId })),
		RequestedCloseInvitationDialog: ($) => $.evolve({ inviteEmail: null }),
		SucceededArchiveRequest: ($) => $.evolve({ isArchiving: false }),
		FailedArchiveRequest: ($) => $.evolve({ isArchiving: false }),
		SucceededUpdateSettings: ($) => $.evolve({ isUpdatingSettings: false }),
		FailedUpdateSettings: ($) => $.evolve({ isUpdatingSettings: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'scope',
			bridgeStream(ApiBridge).pipe(
				Stream.map(({ authScope }) => `${authScope.userId}:${authScope.organizationId}`),
				Stream.changes,
				Stream.map((scopeKey) => AccessRequestsSettingsMessage.ChangedScope({ scopeKey })),
			),
		),
		Subscription.make('list', [model.status], ([status]) =>
			apiQueryStream((api) => {
				const options = api.queryClient.auth.admin.accessRequests.list.queryOptions({ input: { status } })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope),
					refetchOnWindowFocus: true,
				}
			}).pipe(Stream.map((list) => AccessRequestsSettingsMessage.ChangedList({ list }))),
		),
		Subscription.make(
			'pending-count',
			apiQueryStream((api) => {
				const options = api.queryClient.auth.admin.accessRequests.unreadCount.queryOptions({ input: {} })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope),
					refetchInterval: 60_000,
					refetchOnWindowFocus: true,
				}
			}).pipe(Stream.map((pendingCount) => AccessRequestsSettingsMessage.ChangedPendingCount({ pendingCount }))),
		),
		// The archived count is only wanted while another tab shows.
		model.status !== 'archived' &&
			Subscription.make(
				'archived-list',
				apiQueryStream((api) => {
					const options = api.queryClient.auth.admin.accessRequests.list.queryOptions({
						input: { status: 'archived' },
					})
					return {
						...options,
						queryKey: [...options.queryKey, api.authScope],
						enabled: isEnabled(api.authScope),
					}
				}).pipe(
					Stream.map((archivedList) => AccessRequestsSettingsMessage.ChangedArchivedList({ archivedList })),
				),
			),
		Subscription.make(
			'settings',
			apiQueryStream((api) => {
				const options = api.queryClient.auth.admin.organizations.settings.get.queryOptions({ input: {} })
				return {
					...options,
					queryKey: [...options.queryKey, api.authScope],
					enabled: isEnabled(api.authScope),
					refetchInterval: 10_000,
				}
			}).pipe(Stream.map((settings) => AccessRequestsSettingsMessage.ChangedSettings({ settings }))),
		),
	],
	view: (h, model) => {
		const { status, inviteEmail, scopeKey, list, pendingCount, archivedList, settings } = model
		const settingsBlocked = settings === null || settings.isLoading || settings.isError

		const renderArtifact = (request: AccessRequestItem) => {
			const artifactId = request.artifactId
			return [
				artifactId
					? h.button
							.attr('type', 'button')
							.class('text-left text-accent hover:underline')
							.on('click', AccessRequestsSettingsMessage.ClickedArtifact({ artifactId }))
							.children(request.artifactTitle)
					: h.span.class('text-muted-foreground').children(request.artifactTitle),
			]
		}

		const renderPendingActions = (request: AccessRequestItem) => [
			h.div.class('flex gap-2').children(
				Button(h, { size: 'sm' })
					.on('click', AccessRequestsSettingsMessage.ClickedInvite({ email: request.requesterEmail }))
					.children('Invite'),
				Button(h, { size: 'sm', variant: 'outline' })
					.disabled(model.isArchiving)
					.on('click', AccessRequestsSettingsMessage.ClickedArchive({ requestId: request.id }))
					.children('Archive'),
			),
		]

		return h.div.class('space-y-6').children(
			h.section.class('flex items-start justify-between gap-8 border-b border-border pb-5').children(
				h.div.children(
					h.h2.class('text-sm font-medium text-foreground').children('Allow access requests'),
					h.p
						.class('mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground')
						.children(
							'Allow non-members to request access to artifacts in this organization. When disabled, people without access see “Artifact Not Found” instead of a request-access screen.',
						),
				),
				Switch(h, {
					checked: settings?.data?.accessRequestsEnabled ?? true,
					disabled: settingsBlocked || model.isUpdatingSettings,
					onCheckedChange: (checked) =>
						AccessRequestsSettingsMessage.ToggledAccessRequestsEnabled({ checked }),
				}).attr('aria-label', 'Allow access requests'),
			),
			settings?.isError
				? h.div
						.class('flex items-center gap-3 text-xs text-destructive')
						.attr('role', 'alert')
						.children(
							'Unable to load organization settings.',
							Button(h, { size: 'sm', variant: 'outline' })
								.on('click', AccessRequestsSettingsMessage.ClickedRetrySettings())
								.children('Retry'),
						)
				: null,
			AccessRequestQueue(h, {
				status,
				onStatusChange: (next) => AccessRequestsSettingsMessage.SelectedStatus({ status: next }),
				requests: list?.data ?? [],
				pendingCount: pendingCount?.data?.count,
				archivedCount: status === 'archived' ? list?.data?.length : archivedList?.data?.length,
				isLoading: list === null || list.isLoading,
				error: list?.error,
				onRetry: () => AccessRequestsSettingsMessage.ClickedRetryList(),
				renderArtifact,
				renderPendingActions,
			}),
			inviteEmail !== null
				? InvitationDialog(h, {
						key: `${scopeKey}:${inviteEmail}`,
						props: {
							open: true,
							defaultEmail: inviteEmail,
							description: 'Invite this requester to join your organization.',
						},
						onEmit: {
							RequestedClose: () => AccessRequestsSettingsMessage.RequestedCloseInvitationDialog(),
						},
					})
				: null,
		)
	},
})
