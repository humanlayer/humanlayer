import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { AWAIT_TX_TIMEOUT, type CollectionHealthTracker, type SyncVersion } from '@humanlayer/sync'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { UtilsRecord } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'

import { getArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { getArtifactsCollection } from '@/collections/electric/artifacts'
import { getArtifactsMetadataCollection } from '@/collections/electric/artifacts-metadata'
import { getSessionsCollection } from '@/collections/electric/sessions'
import { getTasksCollection } from '@/collections/electric/tasks'
import {
	destroyQueryArtifactCommentsCollection,
	getQueryArtifactCommentsCollection,
} from '@/collections/query/artifact-comments'
import { destroyQueryArtifactsCollection, getQueryArtifactsCollection } from '@/collections/query/artifacts'
import {
	destroyQueryArtifactsMetadataCollection,
	getQueryArtifactsMetadataCollection,
} from '@/collections/query/artifacts-metadata'
import { destroyQuerySessionsCollection, getQuerySessionsCollection } from '@/collections/query/sessions'
import { destroyQueryTasksCollection, getQueryTasksCollection } from '@/collections/query/tasks'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { tracker } from './SyncProvider'
import type { SyncContextValue, SyncInternalContextValue } from './SyncProvider.shared'

const SYNC_VERSION: SyncVersion = 2

type Modes = ReturnType<CollectionHealthTracker['getAllModes']>

interface ElectricLike {
	readonly utils: UtilsRecord
}

interface QueryLike {
	readonly utils: { readonly refetch: () => Promise<unknown> | undefined }
}

// One collection's electric half, its lazily created query fallback and the swap between them (the provider's ref and
// its `switch` cases).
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
		destroyQuery: () => {
			if (query) {
				spec.destroyQuery()
				query = null
			}
		},
		pick: (modes: Modes): E | Q => (modes[spec.name] === 'query' ? (query ?? spec.electric) : spec.electric),
		// Electric mode: wait for the transaction to sync back. Query mode: refetch so the collection reflects it.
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
	left.artifactCommentsCollection === right.artifactCommentsCollection &&
	left.artifactsCollection === right.artifactsCollection &&
	left.artifactsMetadataCollection === right.artifactsMetadataCollection &&
	left.sessionsCollection === right.sessionsCollection &&
	left.tasksCollection === right.tasksCollection

// The provider's body for one auth value: creates the collections (the `useMemo`s), keeps the query fallbacks in step
// with the tracker's modes (the `useEffect`), and publishes the sync context and its internal twin whenever what a
// consumer sees changes.
const syncCollectionsStream = (input: {
	readonly userId: string | null
	readonly organizationId: string | null
	readonly isLoading: boolean
}): Stream.Stream<void> =>
	Stream.callback<void>(
		(queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const { userId, organizationId, isLoading } = input
					// Wire settings store force mode to tracker before the collections are created, as the render did.
					tracker.forceAllMode(useSettingsStore.getState().syncForceMode)
					const fullApiClient = readApi()
					const queryClient = readQueryClient()
					const getAccessToken = () => readBridge(AuthBridge).getAccessToken()
					const electricArgs = [
						userId,
						organizationId,
						getAccessToken,
						isLoading,
						tracker,
						SYNC_VERSION,
					] as const
					const queryArgs = [
						userId,
						organizationId,
						fullApiClient,
						tracker,
						queryClient,
						SYNC_VERSION,
					] as const

					const artifacts = makeSlot({
						name: 'artifacts',
						electric: getArtifactsCollection(...electricArgs),
						createQuery: () => getQueryArtifactsCollection(...queryArgs),
						destroyQuery: () => destroyQueryArtifactsCollection(userId, organizationId, SYNC_VERSION),
					})
					const artifactComments = makeSlot({
						name: 'artifactComments',
						electric: getArtifactCommentsCollection(...electricArgs),
						createQuery: () => getQueryArtifactCommentsCollection(...queryArgs),
						destroyQuery: () =>
							destroyQueryArtifactCommentsCollection(userId, organizationId, SYNC_VERSION),
					})
					const artifactsMetadata = makeSlot({
						name: 'artifactsMetadata',
						electric: getArtifactsMetadataCollection(...electricArgs),
						createQuery: () => getQueryArtifactsMetadataCollection(...queryArgs),
						destroyQuery: () =>
							destroyQueryArtifactsMetadataCollection(userId, organizationId, SYNC_VERSION),
					})
					const sessions = makeSlot({
						name: 'sessions',
						electric: getSessionsCollection(...electricArgs),
						createQuery: () => getQuerySessionsCollection(...queryArgs),
						destroyQuery: () => destroyQuerySessionsCollection(userId, organizationId, SYNC_VERSION),
					})
					const tasks = makeSlot({
						name: 'tasks',
						electric: getTasksCollection(...electricArgs),
						createQuery: () => getQueryTasksCollection(...queryArgs),
						destroyQuery: () => destroyQueryTasksCollection(userId, organizationId, SYNC_VERSION),
					})
					const slots = [artifacts, artifactComments, artifactsMetadata, sessions, tasks]

					const confirmTx: SyncInternalContextValue['confirmTx'] = {
						sessions: sessions.confirmTx,
						tasks: tasks.confirmTx,
						artifacts: artifacts.confirmTx,
						artifactComments: artifactComments.confirmTx,
						artifactsMetadata: artifactsMetadata.confirmTx,
					}

					// Consumers restart their live queries when the sync value changes identity, so republish only on a real change.
					let lastSync: SyncContextValue | null = null
					let lastModes: Modes | null = null
					const publish = () => {
						const modes = tracker.getAllModes()
						const sync: SyncContextValue = {
							artifactCommentsCollection: artifactComments.pick(modes),
							artifactsCollection: artifacts.pick(modes),
							artifactsMetadataCollection: artifactsMetadata.pick(modes),
							sessionsCollection: sessions.pick(modes),
							tasksCollection: tasks.pick(modes),
						}
						if (lastSync === null || !sameSync(lastSync, sync)) {
							lastSync = sync
							stageBridge(SyncBridge, sync)
						}
						if (lastModes !== modes) {
							lastModes = modes
							stageBridge(SyncInternalBridge, { tracker, modes, confirmTx })
						}
						announceBridge()
						Queue.offerUnsafe(queue, undefined)
					}

					// Initialize: create query collections for any collection already in query mode.
					for (const [name, mode] of Object.entries(tracker.getAllModes())) {
						if (mode === 'query') {
							slots.find((slot) => slot.name === name)?.ensureQuery()
						}
					}
					publish()

					// The ref is filled before the swap is published, as the provider's onChange did before React re-rendered.
					const unsubscribeModeListener = tracker.onChange((name, mode) => {
						const slot = slots.find((candidate) => candidate.name === name)
						if (mode === 'query') {
							slot?.ensureQuery()
						} else {
							slot?.destroyQuery()
						}
						publish()
					})

					// Cleanup: unsubscribe and destroy all active query collections
					return () => {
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
	PublishedSync: {},
})

/**
 * The sync provider: publishes the sync collections (`SyncBridge`) and their health and confirm helpers
 * (`SyncInternalBridge`) for the ports below it, and takes them back (null) when it goes. Its children are drawn once the
 * first value is published, so a descendant's first read finds it. Draw it as `SyncProvider(h, { slots: { children } })`.
 */
export const SyncProvider = Html.component({
	name: 'SyncProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		isLoading: Schema.Boolean,
		published: Schema.Boolean,
	}),
	message: SyncProviderMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: () => {
		const { user, organizationId, isLoading } = readBridge(AuthBridge)
		return { userId: user?.id ?? null, organizationId: organizationId ?? null, isLoading, published: false }
	},
	update: {
		ChangedAuth: ($, { userId, organizationId, isLoading }) => $.evolve({ userId, organizationId, isLoading }),
		PublishedSync: ($) => ($.model.published ? $.model : $.evolve({ published: true })),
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
		Subscription.make(
			'force-mode',
			zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
				Stream.tap((mode) => Effect.sync(() => tracker.forceAllMode(mode))),
				Stream.drain,
			),
		),
		// Outside the provider there is no sync context: `useSync()` threw there, the bridge reads null.
		Subscription.make(
			'unpublish',
			heldStream({
				hold: () => () => {
					stageBridge(SyncBridge, null)
					stageBridge(SyncInternalBridge, null)
					announceBridge()
				},
			}),
		),
		Subscription.make(
			'sync-collections',
			[model.userId, model.organizationId, model.isLoading],
			([userId, organizationId, isLoading]) =>
				syncCollectionsStream({ userId, organizationId, isLoading }).pipe(
					Stream.map(() => SyncProviderMessage.PublishedSync()),
				),
		),
	],
	view: (h, model) => (model.published ? h.slots.children : h.text('')),
})
