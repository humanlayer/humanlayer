import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import type { ProjectSidebarStore } from '@/hooks/stores/projectSidebarStore'

const ProjectSidebarGroups = Schema.Array(Schema.Struct({ id: Schema.String, taskIds: Schema.Array(Schema.String) }))

// `useMountEffect(observe)`: the snapshot the Subscription started with is the one observed. The parent re-keys the
// component when the snapshot changes, so a new snapshot is a new mount.
const observeStream = (store: ProjectSidebarStore, groups: typeof ProjectSidebarGroups.Type): Stream.Stream<never> =>
	Stream.fromEffect(
		Effect.sync(() => {
			const sync = readBridge(SyncBridge)
			// A sync archive may have reached the collection before the React query snapshot catches up.
			store.getState().observe(
				groups.map((group) => ({
					...group,
					taskIds: group.taskIds.filter((id) => !sync?.tasksCollection.state.get(id)?.archived),
				})),
			)
		}),
	).pipe(Stream.drain)

// One keyed mount observes one authoritative snapshot, never infers deletion from missing rows.
// Draw it as `ProjectSidebarOrderSnapshot(h, { props: { store, groups } })`. It draws nothing.
export const ProjectSidebarOrderSnapshot = Html.component({
	name: 'ProjectSidebarOrderSnapshot',
	props: Schema.Struct({ store: opaque<ProjectSidebarStore>(), groups: ProjectSidebarGroups }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [Subscription.make('observe-order', observeStream(props.store, props.groups))],
	view: (h) => h.text(''),
})

// The archived rows the store learns about: the collection's initial state, then every change.
const archiveStream = (store: ProjectSidebarStore): Stream.Stream<never> =>
	bridgeStream(SyncBridge).pipe(
		Stream.map((sync) => sync?.tasksCollection ?? null),
		// Electric↔query failover replaces the collection. Its identity is part of the subscription lifetime.
		Stream.changesWith(
			(left, right) => left === right || (left !== null && right !== null && left.id === right.id),
		),
		Stream.switchMap((tasksCollection) =>
			tasksCollection === null
				? Stream.empty
				: heldStream({
						hold: () => {
							const subscription = tasksCollection.subscribeChanges(
								(changes) => {
									const archived = changes
										.filter((change) => change.type !== 'delete' && change.value.archived)
										.map((change) => change.value.id)
									if (archived.length) {
										store.getState().archive(archived)
									}
								},
								{ includeInitialState: true },
							)
							return () => subscription.unsubscribe()
						},
					}),
		),
	)

// Draw it as `ProjectSidebarArchiveSync(h, { props: { store } })`. It draws nothing.
export const ProjectSidebarArchiveSync = Html.component({
	name: 'ProjectSidebarArchiveSync',
	props: Schema.Struct({ store: opaque<ProjectSidebarStore>() }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [Subscription.make('archive-sync', archiveStream(props.store))],
	view: (h) => h.text(''),
})
