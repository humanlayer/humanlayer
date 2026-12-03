import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Theme } from '@humanlayer/ui/components/theme-provider.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { ThemeBridge } from '@humanlayer/ui/effect-ui/theme-bridge'
import { themeToShiki } from '@humanlayer/ui/lib/shiki-theme-mapping'
import { getOrCreateWorkerPoolSingleton, terminateWorkerPoolSingleton } from '@pierre/diffs/worker'
import DiffsHighlighterWorker from '@pierre/diffs/worker/worker.js?worker'
import { Effect, Schema, Stream } from 'effect'

import { logger } from '@/lib/logger'

// Two workers keep highlighting off the main thread without paying for
// Pierre's default pool of eight; each dev-mode worker fetches the whole
// unbundled module graph, which is expensive in the WKWebView.
export const POOL_OPTIONS = { workerFactory: () => new DiffsHighlighterWorker(), poolSize: 2 }

const WiredDiffWorkerPoolProviderMessage = UiSchema.TaggedEnum({
	ChangedShikiTheme: { theme: Schema.String },
})

const shikiThemeOf = (bridged: { readonly theme: Theme } | undefined) =>
	(bridged === undefined ? undefined : themeToShiki[bridged.theme]) ?? 'github-dark'

const workersAvailable = typeof Worker !== 'undefined'

const warnWithoutWorkers = Stream.fromEffect(
	Effect.sync(() => {
		logger.warn('Web Workers unavailable; diff highlighting stays on the main thread')
	}),
).pipe(Stream.drain)

// The pool lives as long as the provider: Pierre's singleton is terminated when the provider goes.
const holdPool = Stream.callback<never>(() =>
	Effect.gen(function* () {
		const pool = yield* Effect.acquireRelease(
			Effect.sync(() =>
				getOrCreateWorkerPoolSingleton({
					poolOptions: POOL_OPTIONS,
					highlighterOptions: { theme: shikiThemeOf(readBridge(ThemeBridge)) },
				}),
			),
			() => Effect.sync(terminateWorkerPoolSingleton),
		)
		// Interrupted with the scope, so a pool that settles after the provider went logs nothing.
		yield* Effect.tryPromise(() => pool.initialize()).pipe(
			Effect.match({
				onSuccess: () => {
					const stats = pool.getStats()
					if (stats.workersFailed) {
						logger.warn('Diff highlight worker pool failed; highlighting falls back to the main thread', {
							stats,
						})
					} else {
						logger.info('Diff highlight worker pool ready', { workers: stats.totalWorkers })
					}
				},
				onFailure: (error) => {
					logger.warn('Diff highlight worker pool failed to initialize', {
						error: error.cause instanceof Error ? error.cause.message : String(error.cause),
					})
				},
			}),
			Effect.forkScoped,
		)
	}),
)

// The pool tokenizes with its own theme, not the per-view option, so app theme changes are pushed into it.
const pushTheme = (theme: string) =>
	Stream.fromEffect(
		Effect.promise(() =>
			getOrCreateWorkerPoolSingleton({ poolOptions: POOL_OPTIONS, highlighterOptions: { theme } })
				.setRenderOptions({ theme })
				.catch(() => undefined),
		),
	).pipe(Stream.drain)

// The port of `WiredDiffWorkerPoolProvider`: runs Pierre's Shiki highlighting in a shared worker pool. Mount once at the app shell.
// Draw it as `WiredDiffWorkerPoolProvider(h, { slots: { children } })`.
export const WiredDiffWorkerPoolProvider = Html.component({
	name: 'WiredDiffWorkerPoolProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({ theme: Schema.String }),
	message: WiredDiffWorkerPoolProviderMessage,
	slots: ['children'],
}).make({
	init: () => ({ theme: shikiThemeOf(readBridge(ThemeBridge)) }),
	update: {
		ChangedShikiTheme: ($, { theme }) => $.evolve({ theme }),
	},
	view: (h) => h.slots.children,
	subscriptions: ({ model }) =>
		workersAvailable
			? [
					Subscription.make(
						'shiki-theme',
						bridgeStream(ThemeBridge).pipe(
							Stream.map((bridged) =>
								WiredDiffWorkerPoolProviderMessage.ChangedShikiTheme({ theme: shikiThemeOf(bridged) }),
							),
						),
					),
					Subscription.make('worker-pool', holdPool),
					Subscription.make('worker-pool-theme', [model.theme], ([theme]) => pushTheme(theme)),
				]
			: [Subscription.make('warn-without-workers', warnWithoutWorkers)],
})
