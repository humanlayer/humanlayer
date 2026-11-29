import type { CheckRowType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Stream } from 'effect'

import { createPrStatusStreamDB, type PrStatusStreamDB } from '@/collections/stream/pr-status'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, queryStream } from '@/effect-ui/query.ui'
import { streamLivenessStream } from '@/hooks/useStreamLiveness.ui'

import {
	buildPrStatusResult,
	deriveStreamRows,
	NO_CHECKS,
	type PrStatusStreamResult,
	type PrStatusStreamStateInput,
	preloadStreamDB,
	type UsePrStatusStreamInput,
} from './usePrStatusStream'

// `usePrStatusStream(input)` as a Stream of its result (schema: `opaque<PrStatusStreamResult>()`): the first value comes at
// once, then one after every change of the pull request query, the stream's preload, its rows or its liveness. Key the
// Subscription on `prStatusStreamKey(input)`, and keep the input's scope, repository and branch in the Model:
//   Subscription.make('pr-status', [prStatusStreamKey(input)], ([key]) =>
//     prStatusStreamOfKey(key).pipe(Stream.map((prStatus) => Message.ChangedPrStatus({ prStatus }))))
// A change of key starts over, as the hook did with new arguments. The API client, the token fetcher and the loading flag
// are read from the bridged AuthKit and API values, so `AuthBridge` and `ApiBridge` must be published above the tree.
export const prStatusStreamKey = (input: UsePrStatusStreamInput): string => JSON.stringify(input)

export const prStatusStreamOfKey = (key: string): Stream.Stream<PrStatusStreamResult> =>
	// SAFETY: the key is `prStatusStreamKey(input)`, so it parses back to that input.
	prStatusStream(JSON.parse(key) as UsePrStatusStreamInput)

// What the StreamDB of one stream path holds: the hook's `preloadQuery`, `useStreamLiveness` and `useStreamRows`.
interface Stage {
	readonly hasSynced: boolean
	readonly preloadFailed: boolean
	readonly staleSince: number | null
	readonly pullRequest: PullRequestRowType | null
	readonly checks: CheckRowType[]
}

const NO_STAGE: Stage = {
	hasSynced: false,
	preloadFailed: false,
	staleSince: null,
	pullRequest: null,
	checks: NO_CHECKS,
}

// A value with subscribers: what a `useState` was, for pieces that other pieces follow as a Stream.
const makeCell = <A>(initial: A) => {
	let value = initial
	const listeners = new Set<() => void>()
	return {
		read: () => value,
		set: (next: A) => {
			if (Object.is(next, value)) {
				return
			}
			value = next
			for (const listener of listeners) {
				listener()
			}
		},
		stream: () =>
			storeStream({
				subscribe: (changed) => {
					listeners.add(changed)
					return () => {
						listeners.delete(changed)
					}
				},
				read: () => value,
			}),
	}
}

interface StageInput {
	readonly streamPath: string
	readonly generation: number
	readonly getAccessToken: () => Promise<string | null>
	readonly onStreamLost: () => void
}

// Once the preload settled: the watchdog and the two live queries over the stream's collections.
const syncedStage = (db: PrStatusStreamDB, input: StageInput): Stream.Stream<Stage> =>
	Stream.zipLatestAll(
		streamLivenessStream({ db, getAccessToken: input.getAccessToken, onStreamLost: input.onStreamLost }),
		liveQueryStream((q) => q.from({ pullRequest: db.collections.pullRequest })),
		liveQueryStream((q) => q.from({ checks: db.collections.checks })),
	).pipe(
		Stream.map(([staleSince, pullRequestRead, checksRead]) => ({
			hasSynced: true,
			preloadFailed: false,
			staleSince,
			...deriveStreamRows(db, pullRequestRead.data, checksRead.data),
		})),
	)

// The hook's `useMemo` of the StreamDB (closed by its effect's cleanup) and what it reads from it. The preload query has
// the hook's key, so a result cached under it is reused as it was there.
const stageStream = (input: StageInput): Stream.Stream<Stage> =>
	Stream.unwrap(
		Effect.acquireRelease(
			Effect.sync(() =>
				createPrStatusStreamDB({ streamPath: input.streamPath, getAccessToken: input.getAccessToken }),
			),
			(db) => Effect.sync(() => db.close()),
		).pipe(
			Effect.map((db) =>
				queryStream({
					queryKey: ['pr-status-preload', input.streamPath, input.generation],
					queryFn: () => preloadStreamDB(db),
					enabled: true,
					retry: false,
					// A cached success belongs to the StreamDB that ran it, and a remount builds a new one, so this must re-run rather than report the dead instance's result.
					gcTime: 0,
				}).pipe(
					Stream.map((query) => ({ hasSynced: query.data === true, preloadFailed: query.isError })),
					Stream.changesWith(
						(left, right) =>
							left.hasSynced === right.hasSynced && left.preloadFailed === right.preloadFailed,
					),
					Stream.switchMap(
						(preload): Stream.Stream<Stage> =>
							preload.hasSynced ? syncedStage(db, input) : Stream.make({ ...NO_STAGE, ...preload }),
					),
				),
			),
		),
	)

export const prStatusStream = (input: UsePrStatusStreamInput): Stream.Stream<PrStatusStreamResult> =>
	Stream.callback<PrStatusStreamResult>(
		Effect.fnUntraced(function* (queue) {
			const { scope, repoFullName, branch } = input
			// The hook's `ensureQuery`, which its `onStreamLost` refetches.
			let ensure: PrStatusStreamStateInput['ensureData']
			let ensureError: Error | null = null
			let refetchEnsure: (() => Promise<{ data?: unknown }>) | undefined
			let stage = NO_STAGE
			const streamPath = makeCell<string | null>(null)
			const generation = makeCell(0)
			const accessToken = makeCell<(() => Promise<string | null>) | null>(null)
			const received = makeCell(false)

			const publish = () => {
				if (!received.read()) {
					return
				}
				Queue.offerUnsafe(
					queue,
					buildPrStatusResult({
						ensureError,
						ensureData: ensure,
						preloadFailed: stage.preloadFailed,
						hasSynced: stage.hasSynced,
						pullRequest: stage.pullRequest,
						checks: stage.checks,
						staleSince: stage.staleSince,
					}),
				)
			}

			// A failed refetch keeps the stale panel: rebuilding against a 503 would leave no tab at all.
			const onStreamLost = () => {
				void refetchEnsure?.().then((result) => {
					if (result.data) {
						stage = NO_STAGE
						generation.set(generation.read() + 1)
						publish()
					}
				})
			}

			const ensureResults = bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.isLoading),
				Stream.changes,
				Stream.switchMap((isLoading) =>
					apiQueryStream((api) => ({
						...api.queryClient.integrations.github.pullRequests.ensureStream.queryOptions({
							input: { ...scope, repoFullName, branch },
							context: { silent: true },
						}),
						enabled: !isLoading,
						retry: false,
						staleTime: 30_000,
						refetchOnWindowFocus: true,
					})),
				),
			)

			yield* ensureResults.pipe(
				Stream.runForEach((query) =>
					Effect.sync(() => {
						ensure = query.data
						ensureError = query.isError ? query.error : null
						refetchEnsure = query.refetch
						received.set(true)
						const nextPath = query.data?.streamPath ?? null
						if (nextPath !== streamPath.read()) {
							// A new stream path is a new StreamDB, which has not preloaded.
							stage = NO_STAGE
							streamPath.set(nextPath)
						}
						publish()
					}),
				),
				Effect.forkScoped,
			)

			yield* bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.getAccessToken),
				Stream.changes,
				Stream.runForEach((getAccessToken) =>
					Effect.sync(() => {
						if (accessToken.read() !== null) {
							stage = NO_STAGE
						}
						accessToken.set(getAccessToken)
					}),
				),
				Effect.forkScoped,
			)

			// The hook rebuilt its StreamDB when the path, the token fetcher or the generation changed.
			yield* Stream.zipLatestAll(streamPath.stream(), accessToken.stream(), generation.stream()).pipe(
				Stream.switchMap(([path, getAccessToken, generationNow]) =>
					path === null || getAccessToken === null
						? Stream.empty
						: stageStream({
								streamPath: path,
								generation: generationNow,
								getAccessToken,
								onStreamLost,
							}).pipe(Stream.map((next) => ({ next, path, getAccessToken, generationNow }))),
				),
				Stream.runForEach(({ next, path, getAccessToken, generationNow }) =>
					Effect.sync(() => {
						// An emission of a StreamDB that has been replaced since is dropped.
						if (
							path !== streamPath.read() ||
							getAccessToken !== accessToken.read() ||
							generationNow !== generation.read()
						) {
							return
						}
						stage = next
						publish()
					}),
				),
				Effect.forkScoped,
			)
		}),
		// Only the latest result matters.
		{ bufferSize: 1, strategy: 'sliding' },
	)
