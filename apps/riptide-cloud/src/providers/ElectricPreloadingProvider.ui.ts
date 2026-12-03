import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { liveQueryStream, syncStream } from '@/effect-ui/live-query.ui'
import type { SyncContextValue } from '@/providers/SyncProvider.shared'

// A live query kept open over one sync collection, restarted only when that collection changes (the hook's deps).
const keepHot = (pick: (sync: SyncContextValue) => SyncContextValue[keyof SyncContextValue]) =>
	syncStream().pipe(
		Stream.map((sync) => (sync === null ? null : pick(sync))),
		Stream.changesWith((left, right) => left === right),
		Stream.switchMap((collection) =>
			collection === null ? Stream.empty : liveQueryStream((q) => q.from({ rows: collection })),
		),
		Stream.drain,
	)

/**
 * Keeps Electric collections syncing continuously so data is available
 * immediately when navigating between pages.
 *
 * Without this, collections using syncMode: 'on-demand' only sync while
 * a component has an active live query subscription. Navigating away
 * tears down the sync stream, causing re-fetches on every page visit.
 *
 * Draw it as `ElectricPreloadingProvider(h, { slots: { children } })` under `SyncProvider`.
 */
export const ElectricPreloadingProvider = Html.component({
	name: 'ElectricPreloadingProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [
		// Keep tasks collection hot (used by tasks list, breadcrumb, task detail)
		Subscription.make(
			'tasks',
			keepHot((sync) => sync.tasksCollection),
		),
		// Keep artifacts metadata collection hot (used by breadcrumb, task artifacts list)
		Subscription.make(
			'artifacts-metadata',
			keepHot((sync) => sync.artifactsMetadataCollection),
		),
	],
	view: (h) => h.slots.children,
})
