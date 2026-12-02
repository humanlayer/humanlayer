import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import {
	BaseQueryBuilder,
	type CollectionStatus,
	type Context,
	createLiveQueryCollection,
	createLiveQueryObserver,
	type DeferredLiveQueryCollections,
	type GetResult,
	type InferResultType,
	type InitialQueryBuilder,
	isCollection,
	type LiveQueryCollectionConfig,
	prepareLiveQueryValue,
	type QueryBuilder,
} from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'

import { SyncBridge } from './bridge-keys'

// What `useLiveQuery` returned, as one value a Model holds (schema: `opaque<LiveQueryRead<...>>()`).
export interface LiveQueryRead<TContext extends Context> {
	readonly state: ReadonlyMap<string | number, GetResult<TContext>> | undefined
	readonly data: InferResultType<TContext> | undefined
	readonly status: CollectionStatus | 'disabled'
	readonly isLoading: boolean
	readonly isReady: boolean
	readonly isIdle: boolean
	readonly isError: boolean
	readonly isCleanedUp: boolean
	readonly isEnabled: boolean
}

// The read a Model starts from, before its Subscription delivered one: what `useLiveQuery` returns for a disabled query.
export const noLiveQueryRead = <TContext extends Context>(): LiveQueryRead<TContext> => ({
	state: undefined,
	data: undefined,
	status: 'disabled',
	isLoading: false,
	isReady: true,
	isIdle: false,
	isError: false,
	isCleanedUp: false,
	isEnabled: false,
})

const GC_TIME_MS = 1

const collectionOf = (prepared: unknown) => {
	if (prepared === undefined || prepared === null) {
		return null
	}
	if (isCollection(prepared)) {
		prepared.startSyncImmediate()
		return prepared
	}
	if (prepared instanceof BaseQueryBuilder) {
		return createLiveQueryCollection({ query: prepared, startSync: true, gcTime: GC_TIME_MS })
	}
	// SAFETY: prepareLiveQueryValue returns a collection, a query builder, or a live query config: this is the config.
	return createLiveQueryCollection({
		startSync: true,
		gcTime: GC_TIME_MS,
		...(prepared as LiveQueryCollectionConfig<Context>),
	})
}

type LiveQuery<TContext extends Context> = (q: InitialQueryBuilder) => QueryBuilder<TContext> | undefined | null

// `useLiveQuery(query, deps)` as a Stream: the read now, then after every change. The query is built once, when the
// Subscription starts, so everything it captures must be in the Subscription's deps (as it was in the hook's deps).
export const liveQueryStream = <TContext extends Context>(
	query: LiveQuery<TContext>,
): Stream.Stream<LiveQueryRead<TContext>> =>
	Stream.suspend(() => {
		const deferred: DeferredLiveQueryCollections = new Set()
		const collection = collectionOf(prepareLiveQueryValue(query, undefined, deferred))
		const resume = () => {
			for (const waiting of deferred) {
				waiting._resumeSyncStart()
			}
			deferred.clear()
		}
		const observer = createLiveQueryObserver(collection, { mode: 'wholesale', onPreload: resume })
		return storeStream({
			subscribe: (changed) => {
				const stop = observer.subscribe(() => changed())
				resume()
				return () => {
					stop()
					observer.dispose()
				}
			},
			// SAFETY: the observer's snapshot of a query over TContext has that query's rows.
			read: () => observer.getSnapshot() as LiveQueryRead<TContext>,
		})
	})

// A live query over the app's sync collections (`useSync()` + `useLiveQuery`). It restarts when the sync context
// changes (sign-in, organization switch) and reads as disabled while there is none.
//   Subscription.make('session', [sessionId], ([sessionId]) =>
//     syncLiveQueryStream((q, sync) => q.from({ sessions: sync.sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId)))
//       .pipe(Stream.map((read) => Message.ChangedSession({ read }))))
export const syncLiveQueryStream = <TContext extends Context>(
	query: (q: InitialQueryBuilder, sync: SyncContextValue) => QueryBuilder<TContext> | undefined | null,
): Stream.Stream<LiveQueryRead<TContext>> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync) =>
			sync === null ? Stream.make(noLiveQueryRead<TContext>()) : liveQueryStream<TContext>((q) => query(q, sync)),
		),
	)

// The sync context itself (`useSync()`), for a Command that writes through a collection: `readSync().sessionsCollection.update(...)`.
export const syncStream = () => bridgeStream(SyncBridge)
