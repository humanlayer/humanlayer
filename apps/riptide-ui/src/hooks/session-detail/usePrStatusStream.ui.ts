import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import {
	type CheckRowType,
	checksOnCurrentCommit,
	mergeCheckRows,
	type PullRequestRowType,
} from '@humanlayer/streams/pr-status'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Stream } from 'effect'

import { createPrStatusStreamDB, type PrStatusStreamDB } from '@/collections/stream/pr-status'
import { countFailingChecks } from '@/components/github/check-groups'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, queryStream } from '@/effect-ui/query.ui'
import { streamLivenessStream } from '@/hooks/useStreamLiveness.ui'
import { isGitHubChecksPermissionError } from '@/lib/github-panel-error'
import { logger } from '@/lib/logger'

/** `recorded`: the stream has nothing yet, so the panel shows the pull request the server recorded. */
export type PrStatusStreamStatus = 'idle' | 'hydrating' | 'ready' | 'unavailable' | 'permission_required' | 'recorded'

export interface PrStatusStreamResult {
	/** Whether the panel holds status worth counting into the tab badge; a section renders either way. */
	available: boolean
	status: PrStatusStreamStatus
	pullRequest: PullRequestRowType | null
	hasPullRequest: boolean
	/** Every check on the pull request's newest commit, hydrated once and kept live by webhooks. */
	checks: CheckRowType[]
	/** Derived here so the tab badge is live whether or not the GitHub tab is selected. */
	failingCheckCount: number
	repoFullName: string | null
	branch: string | null
	/** When the state was last known current, published only while the stream cannot be reached. */
	staleSince: number | null
}

export const NO_CHECKS: CheckRowType[] = []
const NO_HELD_CHECKS: ReadonlyMap<string, CheckRowType> = new Map()

const UNAVAILABLE: PrStatusStreamResult = {
	available: false,
	status: 'unavailable',
	pullRequest: null,
	hasPullRequest: false,
	checks: NO_CHECKS,
	failingCheckCount: 0,
	repoFullName: null,
	branch: null,
	staleSince: null,
}

const HYDRATING: PrStatusStreamResult = { ...UNAVAILABLE, status: 'hydrating' }
const PERMISSION_REQUIRED: PrStatusStreamResult = { ...UNAVAILABLE, available: true, status: 'permission_required' }

/** Stop an initial preload from remaining hidden in the reader's indefinite reconnect loop. */
export const PR_STATUS_PRELOAD_TIMEOUT_MS = 10_000

async function withTimeout(attempt: Promise<unknown>, timeoutMs: number): Promise<void> {
	// The loser of the race still settles; without a handler its rejection is unhandled.
	void attempt.catch(() => undefined)
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		await Promise.race([
			attempt,
			new Promise((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error('pr-status preload timed out')), timeoutMs)
			}),
		])
	} finally {
		clearTimeout(timer)
	}
}

/** Preloads a StreamDB. A failed or timed out preload closes it, since a second `preload()` after `close()` never resolves. */
export async function preloadStreamDB(stream: PrStatusStreamDB): Promise<true> {
	await withTimeout(stream.preload(), PR_STATUS_PRELOAD_TIMEOUT_MS).catch((error: unknown) => {
		stream.close()
		logger.error('[pr-status] preload failed', error)
		throw error
	})
	return true
}

// The stream is last-write-wins and its writes are not ordered, so the collection's value for a
// check can go backwards. Readers fold through this instead: `mergeCheckRows` keeps the later
// fact per check and is idempotent, so a read that is discarded cannot leave it wrong.
const heldChecksByStream = new WeakMap<PrStatusStreamDB, ReadonlyMap<string, CheckRowType>>()

const foldChecks = (stream: PrStatusStreamDB, observed: readonly CheckRowType[]): CheckRowType[] => {
	const held = heldChecksByStream.get(stream) ?? NO_HELD_CHECKS
	const folded = mergeCheckRows(held, observed)
	if (folded !== held) heldChecksByStream.set(stream, folded)
	return [...folded.values()]
}

/** The pull request and the checks on its current commit, from what the two live queries read. */
export const deriveStreamRows = (
	stream: PrStatusStreamDB | null,
	pullRequestRows: ReadonlyArray<unknown> | undefined,
	checkRows: ReadonlyArray<unknown> | undefined,
) => {
	// SAFETY: the pull request live query selects the stream's `pullRequest` collection, whose rows are PullRequestRowType.
	const pullRequest = (pullRequestRows?.[0] as PullRequestRowType | undefined) ?? null
	// SAFETY: the checks live query selects the stream's `checks` collection, whose rows are CheckRowType.
	const observed = (checkRows as CheckRowType[] | undefined) ?? NO_CHECKS
	const checks = stream ? foldChecks(stream, observed) : NO_CHECKS
	return { pullRequest, checks: checksOnCurrentCommit({ pullRequest, checks }) }
}

export interface UsePrStatusStreamInput {
	scope: PullRequestScope
	repoFullName: string
	branch: string
}

/** The outcomes that the stream rows cannot change; null means the panel has state to render. */
function resolveSettledResult(input: {
	ensureError: unknown
	hasEnsureData: boolean
	preloadFailed: boolean
}): PrStatusStreamResult | null {
	if (input.ensureError !== null) {
		if (isGitHubChecksPermissionError(input.ensureError)) return PERMISSION_REQUIRED
		if (!input.hasEnsureData) return UNAVAILABLE
	}
	return input.preloadFailed ? UNAVAILABLE : null
}

export interface PrStatusStreamStateInput {
	ensureError: unknown
	ensureData: { hasPullRequest: boolean; repoFullName: string; branch: string } | undefined
	preloadFailed: boolean
	hasSynced: boolean
	pullRequest: PullRequestRowType | null
	checks: CheckRowType[]
	staleSince: number | null
}

/** What the panel shows for the ensure query, the preload and the stream's rows as they stand. */
export function buildPrStatusResult(input: PrStatusStreamStateInput): PrStatusStreamResult {
	const settled = resolveSettledResult({
		ensureError: input.ensureError,
		hasEnsureData: Boolean(input.ensureData),
		preloadFailed: input.preloadFailed,
	})
	if (settled) return settled
	if (!input.ensureData) return HYDRATING

	return {
		available: true,
		status: input.hasSynced ? 'ready' : 'hydrating',
		pullRequest: input.pullRequest,
		hasPullRequest: input.ensureData.hasPullRequest,
		checks: input.checks,
		failingCheckCount: countFailingChecks(input.checks),
		repoFullName: input.ensureData.repoFullName,
		branch: input.ensureData.branch,
		staleSince: input.staleSince,
	}
}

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
