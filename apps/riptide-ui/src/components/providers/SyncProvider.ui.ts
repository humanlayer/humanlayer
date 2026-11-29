import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	AccessTokenUnavailableError,
	AWAIT_TX_TIMEOUT,
	type CollectionHealthTracker,
	type SyncVersion,
} from '@humanlayer/sync'
import { announceBridge, bridgeStream, hasBridge, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { UtilsRecord } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'

import { getAgentSlashCommandsCollection } from '@/collections/electric/agent-slash-commands'
import { getApprovalsCollection } from '@/collections/electric/approvals'
import { getArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { getArtifactsCollection } from '@/collections/electric/artifacts'
import { getArtifactsMetadataCollection } from '@/collections/electric/artifacts-metadata'
import { getEventsCollection } from '@/collections/electric/conversation-events'
import { getDiffCommentsCollection } from '@/collections/electric/diff-comments'
import { getOnlineHostsCollection } from '@/collections/electric/online-hosts'
import { getProviderLoginRequestsCollection } from '@/collections/electric/provider-login-requests'
import { getQueuedMessagesCollection } from '@/collections/electric/queued-messages'
import { getSessionsCollection } from '@/collections/electric/sessions'
import { getTaskOrganizationAclsCollection } from '@/collections/electric/task-organization-acls'
import { getTaskUserAclsCollection } from '@/collections/electric/task-user-acls'
import { getTaskUserSettingsCollection } from '@/collections/electric/task-user-settings'
import { getTaskWorkspaceSetupForHostCollection } from '@/collections/electric/task-workspace-setup-for-host'
import { getTasksCollection } from '@/collections/electric/tasks'
import { destroyQueryApprovalsCollection, getQueryApprovalsCollection } from '@/collections/query/approvals'
import {
	destroyQueryArtifactCommentsCollection,
	getQueryArtifactCommentsCollection,
} from '@/collections/query/artifact-comments'
import { destroyQueryArtifactsCollection, getQueryArtifactsCollection } from '@/collections/query/artifacts'
import {
	destroyQueryArtifactsMetadataCollection,
	getQueryArtifactsMetadataCollection,
} from '@/collections/query/artifacts-metadata'
import { destroyQueryEventsCollection, getQueryEventsCollection } from '@/collections/query/conversation-events'
import { destroyQueryDiffCommentsCollection, getQueryDiffCommentsCollection } from '@/collections/query/diff-comments'
import { destroyQueryOnlineHostsCollection, getQueryOnlineHostsCollection } from '@/collections/query/online-hosts'
import {
	destroyQueryProviderLoginRequestsCollection,
	getQueryProviderLoginRequestsCollection,
} from '@/collections/query/provider-login-requests'
import {
	destroyQueryQueuedMessagesCollection,
	getQueryQueuedMessagesCollection,
} from '@/collections/query/queued-messages'
import { destroyQuerySessionsCollection, getQuerySessionsCollection } from '@/collections/query/sessions'
import {
	destroyQueryTaskOrganizationAclsCollection,
	getQueryTaskOrganizationAclsCollection,
} from '@/collections/query/task-organization-acls'
import { destroyQueryTaskUserAclsCollection, getQueryTaskUserAclsCollection } from '@/collections/query/task-user-acls'
import {
	destroyQueryTaskUserSettingsCollection,
	getQueryTaskUserSettingsCollection,
} from '@/collections/query/task-user-settings'
import {
	destroyQueryTaskWorkspaceSetupForHostCollection,
	getQueryTaskWorkspaceSetupForHostCollection,
} from '@/collections/query/task-workspace-setup-for-host'
import { destroyQueryTasksCollection, getQueryTasksCollection } from '@/collections/query/tasks'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { syncAuthReadyStream } from '@/hooks/use-sync-auth-ready.ui'
import { tracker } from '@/services/tracker'

import type { SyncContextValue, SyncInternalContextValue } from './SyncProvider'

const QUERY_COLLECTION_CLEANUP_DELAY_MS = 1_000
const NUDGE_DEBOUNCE_MS = 2000
const SYNC_VERSION: SyncVersion = 2

type Modes = ReturnType<CollectionHealthTracker['getAllModes']>

interface ElectricLike {
	readonly utils: UtilsRecord
}

interface QueryLike {
	readonly utils: { readonly refetch: () => Promise<unknown> | undefined }
}

// One collection's electric half, its lazily created query fallback and the swap between them (the provider's ref + switch cases).
const makeSlot = <E extends ElectricLike, Q extends QueryLike>(spec: {
	readonly name: string
	readonly electric: E
	readonly createQuery: () => Q
	readonly destroyQuery: () => void
}) => {
	let query: Q | null = null
	return {
		name: spec.name,
		ensureQuery: () => {
			if (!query) {
				query = spec.createQuery()
			}
		},
		// The collection is destroyed a beat later, so components still holding it can unsubscribe first.
		destroyQuery: () => {
			if (!query) {
				return
			}
			query = null
			const queryClient = readQueryClient()
			setTimeout(() => {
				spec.destroyQuery()
				void queryClient.cancelQueries({ queryKey: ['sync', spec.name] })
				queryClient.removeQueries({ queryKey: ['sync', spec.name] })
			}, QUERY_COLLECTION_CLEANUP_DELAY_MS)
		},
		refetch: () => query?.utils.refetch(),
		pick: (modes: Modes): E | Q => (modes[spec.name] === 'query' ? (query ?? spec.electric) : spec.electric),
		confirmTx: async (txId: string | number): Promise<void> => {
			if (tracker.getAllModes()[spec.name] === 'query' && query) {
				await query.utils.refetch()
			} else {
				await spec.electric.utils.awaitTxId(Number(txId), AWAIT_TX_TIMEOUT)
			}
		},
	}
}

const sameSync = (left: SyncContextValue, right: SyncContextValue): boolean =>
	Object.entries(left).every(([key, value]) => Object.is(value, Reflect.get(right, key)))

const noop = () => undefined

// The provider's body: creates the collections, keeps the query fallbacks in step with the tracker's modes, nudges them
// when the tab returns, and publishes the sync context (and its internal twin) whenever what a consumer sees changes.
const syncCollectionsStream = (input: {
	readonly userId: string | null
	readonly organizationId: string | null
	readonly isLoading: boolean
	readonly syncAuthReady: boolean
}): Stream.Stream<void> =>
	Stream.callback<void>(
		(queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const { userId, organizationId, isLoading, syncAuthReady } = input
					const apiClient = readApi().client
					const queryClient = readQueryClient()
					const getAccessToken = () => {
						const auth = readBridge(AuthBridge)
						if (auth.isLoading || !auth.user || !auth.organizationId) {
							return Promise.reject(new AccessTokenUnavailableError('Authentication is not ready'))
						}
						return auth.getAccessToken()
					}
					const electricArgs = [
						userId,
						organizationId,
						getAccessToken,
						isLoading,
						tracker,
						SYNC_VERSION,
					] as const

					const sessions = makeSlot({
						name: 'sessions',
						electric: getSessionsCollection(...electricArgs),
						createQuery: () =>
							getQuerySessionsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQuerySessionsCollection(userId, organizationId, SYNC_VERSION),
					})
					const onlineHosts = makeSlot({
						name: 'onlineHosts',
						electric: getOnlineHostsCollection(...electricArgs),
						createQuery: () =>
							getQueryOnlineHostsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryOnlineHostsCollection(userId, organizationId, SYNC_VERSION),
					})
					const agentSlashCommands = getAgentSlashCommandsCollection(...electricArgs)
					const tasks = makeSlot({
						name: 'tasks',
						electric: getTasksCollection(...electricArgs),
						createQuery: () =>
							getQueryTasksCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryTasksCollection(userId, organizationId, SYNC_VERSION),
					})
					const events = makeSlot({
						name: 'conversationEvents',
						electric: getEventsCollection(...electricArgs),
						createQuery: () =>
							getQueryEventsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryEventsCollection(userId, organizationId, SYNC_VERSION),
					})
					const approvals = makeSlot({
						name: 'approvals',
						electric: getApprovalsCollection(...electricArgs),
						createQuery: () =>
							getQueryApprovalsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryApprovalsCollection(userId, organizationId, SYNC_VERSION),
					})
					const artifactComments = makeSlot({
						name: 'artifactComments',
						electric: getArtifactCommentsCollection(...electricArgs),
						createQuery: () =>
							getQueryArtifactCommentsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryArtifactCommentsCollection(userId, organizationId, SYNC_VERSION),
					})
					// The diff comments collection takes no sync version.
					const diffComments = makeSlot({
						name: 'diffComments',
						electric: getDiffCommentsCollection(userId, organizationId, getAccessToken, isLoading, tracker),
						createQuery: () =>
							getQueryDiffCommentsCollection(userId, organizationId, apiClient, tracker, queryClient),
						destroyQuery: () => destroyQueryDiffCommentsCollection(userId, organizationId),
					})
					const artifacts = makeSlot({
						name: 'artifacts',
						electric: getArtifactsCollection(...electricArgs),
						createQuery: () =>
							getQueryArtifactsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryArtifactsCollection(userId, organizationId, SYNC_VERSION),
					})
					const artifactsMetadata = makeSlot({
						name: 'artifactsMetadata',
						electric: getArtifactsMetadataCollection(...electricArgs),
						createQuery: () =>
							getQueryArtifactsMetadataCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryArtifactsMetadataCollection(userId, organizationId, SYNC_VERSION),
					})
					const taskOrganizationAcls = makeSlot({
						name: 'taskOrganizationAcls',
						electric: getTaskOrganizationAclsCollection(...electricArgs),
						createQuery: () =>
							getQueryTaskOrganizationAclsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryTaskOrganizationAclsCollection(userId, organizationId, SYNC_VERSION),
					})
					const taskUserAcls = makeSlot({
						name: 'taskUserAcls',
						electric: getTaskUserAclsCollection(...electricArgs),
						createQuery: () =>
							getQueryTaskUserAclsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryTaskUserAclsCollection(userId, organizationId, SYNC_VERSION),
					})
					const taskUserSettings = makeSlot({
						name: 'taskUserSettings',
						electric: getTaskUserSettingsCollection(...electricArgs),
						createQuery: () =>
							getQueryTaskUserSettingsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryTaskUserSettingsCollection(userId, organizationId, SYNC_VERSION),
					})
					const workspaceSetup = makeSlot({
						name: 'workspaceSetup',
						electric: getTaskWorkspaceSetupForHostCollection(...electricArgs),
						createQuery: () =>
							getQueryTaskWorkspaceSetupForHostCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryTaskWorkspaceSetupForHostCollection(userId, organizationId, SYNC_VERSION),
					})
					const queuedMessages = makeSlot({
						name: 'queuedMessages',
						electric: getQueuedMessagesCollection(...electricArgs),
						createQuery: () =>
							getQueryQueuedMessagesCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () => destroyQueryQueuedMessagesCollection(userId, organizationId, SYNC_VERSION),
					})
					const providerLoginRequests = makeSlot({
						name: 'providerLoginRequests',
						electric: getProviderLoginRequestsCollection(...electricArgs),
						createQuery: () =>
							getQueryProviderLoginRequestsCollection(
								userId,
								organizationId,
								apiClient,
								tracker,
								queryClient,
								SYNC_VERSION,
							),
						destroyQuery: () =>
							destroyQueryProviderLoginRequestsCollection(userId, organizationId, SYNC_VERSION),
					})

					const slots = [
						sessions,
						onlineHosts,
						tasks,
						events,
						approvals,
						artifactComments,
						diffComments,
						artifacts,
						artifactsMetadata,
						taskOrganizationAcls,
						taskUserAcls,
						taskUserSettings,
						workspaceSetup,
						queuedMessages,
						providerLoginRequests,
					]

					const confirmTx: SyncInternalContextValue['confirmTx'] = {
						sessions: sessions.confirmTx,
						tasks: tasks.confirmTx,
						conversationEvents: events.confirmTx,
						approvals: approvals.confirmTx,
						artifactComments: artifactComments.confirmTx,
						diffComments: diffComments.confirmTx,
						artifacts: artifacts.confirmTx,
						artifactsMetadata: artifactsMetadata.confirmTx,
						taskOrganizationAcls: taskOrganizationAcls.confirmTx,
						taskUserAcls: taskUserAcls.confirmTx,
						taskUserSettings: taskUserSettings.confirmTx,
						workspaceSetup: workspaceSetup.confirmTx,
						queuedMessages: queuedMessages.confirmTx,
						providerLoginRequests: providerLoginRequests.confirmTx,
					}

					// Consumers restart their live queries when the sync value changes identity, so republish only on a real change.
					let lastSync: SyncContextValue | null = null
					let lastModes: Modes | null = null
					const publish = () => {
						const modes = tracker.getAllModes()
						const sync: SyncContextValue = {
							sessionsCollection: sessions.pick(modes),
							tasksCollection: tasks.pick(modes),
							eventsCollection: events.pick(modes),
							onlineHostsCollection: onlineHosts.pick(modes),
							approvalsCollection: approvals.pick(modes),
							artifactCommentsCollection: artifactComments.pick(modes),
							diffCommentsCollection: diffComments.pick(modes),
							artifactsCollection: artifacts.pick(modes),
							artifactsMetadataCollection: artifactsMetadata.pick(modes),
							taskOrganizationAclsCollection: taskOrganizationAcls.pick(modes),
							taskUserAclsCollection: taskUserAcls.pick(modes),
							taskUserSettingsCollection: taskUserSettings.pick(modes),
							taskWorkspaceSetupForHostCollection: workspaceSetup.pick(modes),
							queuedMessagesCollection: queuedMessages.pick(modes),
							agentSlashCommandsCollection: agentSlashCommands,
							providerLoginRequestsCollection: providerLoginRequests.pick(modes),
						}
						if (lastSync === null || !sameSync(lastSync, sync)) {
							lastSync = sync
							stageBridge(SyncBridge, sync)
						}
						if (lastModes !== modes) {
							lastModes = modes
							stageBridge(SyncInternalBridge, { tracker, modes, syncAuthReady, confirmTx })
						}
						announceBridge()
						Queue.offerUnsafe(queue, undefined)
					}

					const ensureQuery = (name: string) => {
						if (!syncAuthReady) {
							return
						}
						slots.find((slot) => slot.name === name)?.ensureQuery()
					}
					const destroyQuery = (name: string) => {
						slots.find((slot) => slot.name === name)?.destroyQuery()
					}

					// Collections already degraded before this ran get their query fallback now.
					const currentModes = tracker.getAllModes()
					for (const [name, mode] of Object.entries(currentModes)) {
						if (mode === 'query') {
							ensureQuery(name)
						}
					}
					publish()

					// The ref is filled before the swap is published, as the provider's onChange did before React re-rendered.
					const unsubscribeModeListener = tracker.onChange((name, mode) => {
						if (mode === 'query') {
							ensureQuery(name)
						} else {
							destroyQuery(name)
						}
						publish()
					})

					// A backgrounded tab freezes the poll timers of degraded collections: refetch them when it returns.
					let lastNudgeAt = Number.NEGATIVE_INFINITY
					const refetchDegradedCollections = (trigger: 'online' | 'visibilitychange') => {
						const now = performance.now()
						if (now - lastNudgeAt < NUDGE_DEBOUNCE_MS) {
							return
						}
						lastNudgeAt = now
						const nudged: string[] = []
						for (const slot of slots) {
							// An in-flight fetch already does what the nudge wants, and refetch would cancel it.
							if (queryClient.isFetching({ queryKey: ['sync', slot.name] }) > 0) {
								continue
							}
							const result = slot.refetch()
							if (result) {
								nudged.push(slot.name)
								result.catch(noop)
							}
						}
						if (nudged.length > 0) {
							console.debug('[SyncProvider] recovery nudge', { trigger, nudged })
						}
					}
					const handleOnline = () => refetchDegradedCollections('online')
					const handleVisibilityChange = () => {
						if (document.visibilityState === 'visible') {
							refetchDegradedCollections('visibilitychange')
						}
					}
					window.addEventListener('online', handleOnline)
					document.addEventListener('visibilitychange', handleVisibilityChange)

					return () => {
						window.removeEventListener('online', handleOnline)
						document.removeEventListener('visibilitychange', handleVisibilityChange)
						unsubscribeModeListener()
						for (const slot of slots) {
							slot.destroyQuery()
						}
					}
				}),
				(stop) => Effect.sync(stop),
			),
		{ bufferSize: 1, strategy: 'sliding' },
	)

const SyncProviderMessage = UiSchema.TaggedEnum({
	ChangedAuth: {
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		isLoading: Schema.Boolean,
	},
	ChangedSyncAuthReady: { syncAuthReady: Schema.Boolean },
	PublishedSync: {},
})

// The sync provider: publishes the sync collections (`SyncBridge`) and their health and confirm helpers (`SyncInternalBridge`)
// for the ports and the hook consumers below it. Draw it as `SyncProvider(h, { slots: { children: ... } })`. Its children
// are drawn once the first value is published, so a descendant's first read finds it.
export const SyncProvider = Html.component({
	name: 'SyncProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		isLoading: Schema.Boolean,
		syncAuthReady: Schema.Boolean,
		published: Schema.Boolean,
	}),
	message: SyncProviderMessage,
	slots: ['children'],
}).make({
	init: () => {
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : null
		return {
			userId: auth?.user?.id ?? null,
			organizationId: auth?.organizationId ?? null,
			isLoading: auth?.isLoading ?? true,
			syncAuthReady: false,
			published: false,
		}
	},
	update: {
		ChangedAuth: ($, { userId, organizationId, isLoading }) => $.evolve({ userId, organizationId, isLoading }),
		ChangedSyncAuthReady: ($, { syncAuthReady }) => $.evolve({ syncAuthReady }),
		PublishedSync: ($) => $.evolve({ published: true }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({
					userId: auth.user?.id ?? null,
					organizationId: auth.organizationId ?? null,
					isLoading: auth.isLoading,
				})),
				Stream.changesWith(
					(left, right) =>
						left.userId === right.userId &&
						left.organizationId === right.organizationId &&
						left.isLoading === right.isLoading,
				),
				Stream.map((auth) => SyncProviderMessage.ChangedAuth(auth)),
			),
		),
		// Electric SQL debug mode, for troubleshooting sync issues.
		Subscription.make(
			'electric-debug',
			heldStream({
				hold: () => {
					localStorage.setItem('electric.debug', 'true')
					return noop
				},
			}),
		),
		// AccessTokenUnavailableError is expected before auth is ready and handled by Electric's onError callback: keep it out of "Uncaught (in promise)".
		Subscription.make(
			'access-token-rejections',
			heldStream({
				hold: () => {
					const handler = (event: PromiseRejectionEvent) => {
						if (event.reason instanceof AccessTokenUnavailableError) {
							event.preventDefault()
						}
					}
					window.addEventListener('unhandledrejection', handler)
					return () => window.removeEventListener('unhandledrejection', handler)
				},
			}),
		),
		Subscription.make(
			'force-mode',
			zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
				Stream.tap((mode) => Effect.sync(() => tracker.forceAllMode(mode))),
				Stream.drain,
			),
		),
		model.organizationId !== null &&
			Subscription.make('reset-queries', [model.organizationId], () =>
				Stream.fromEffect(
					Effect.sync(() => {
						void readQueryClient().resetQueries()
					}),
				).pipe(Stream.drain),
			),
		Subscription.make(
			'sync-auth-ready',
			[model.userId, model.organizationId, model.isLoading],
			([userId, organizationId, isLoading]) =>
				syncAuthReadyStream({ userId, organizationId, isAuthLoading: isLoading }).pipe(
					Stream.map((syncAuthReady) => SyncProviderMessage.ChangedSyncAuthReady({ syncAuthReady })),
				),
		),
		Subscription.make(
			'sync-collections',
			[model.userId, model.organizationId, model.isLoading, model.syncAuthReady],
			([userId, organizationId, isLoading, syncAuthReady]) =>
				syncCollectionsStream({ userId, organizationId, isLoading, syncAuthReady }).pipe(
					Stream.map(() => SyncProviderMessage.PublishedSync()),
				),
		),
	],
	view: (h, model) => (model.published ? h.slots.children : h.text('')),
})
