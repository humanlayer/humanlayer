import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { CollectionHealthTracker } from '@humanlayer/sync'
import { Label } from '@humanlayer/ui/components/label.ui'
import { RadioGroup, RadioGroupItem, RadioGroupRoot } from '@humanlayer/ui/components/radio-group.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { tracker } from '@/services/tracker'

type Modes = ReturnType<CollectionHealthTracker['getAllModes']>

const SyncForceMode = Schema.Literals(['auto', 'electric', 'query'])
const isSyncForceMode = Schema.is(SyncForceMode)

const MODE_ITEMS = [
	{ value: 'auto', id: 'sync-mode-auto', label: 'Auto' },
	{ value: 'electric', id: 'sync-mode-electric', label: 'Primary' },
	{ value: 'query', id: 'sync-mode-query', label: 'Fallback' },
] as const

const SyncSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedForceMode: { mode: SyncForceMode },
	ChangedModes: { modes: opaque<Modes>() },
	ChangedOffline: { offline: Schema.Array(Schema.String) },
	PickedForceMode: { value: Schema.String },
})

const SetForceMode = Command.make('app/settings/SetSyncForceMode', { args: { mode: SyncForceMode } }, ({ mode }) =>
	Effect.sync(() => useSettingsStore.getState().setSyncForceMode(mode)).pipe(Effect.as(Component.noop)),
)

// The sync tab: the force-mode radio and each collection's status. `SyncSettingsSection(h, { props: {} })`.
export const SyncSettingsSection = Html.component({
	name: 'SyncSettingsSection',
	model: Schema.Struct({
		forceMode: SyncForceMode,
		modes: opaque<Modes>(),
		offline: Schema.Array(Schema.String),
	}),
	message: SyncSettingsSectionMessage,
}).make({
	init: () => ({
		forceMode: useSettingsStore.getState().syncForceMode,
		modes: tracker.getAllModes(),
		offline: tracker.getOfflineCollections(),
	}),
	update: {
		ChangedForceMode: ($, { mode }) => $.evolve({ forceMode: mode }),
		ChangedModes: ($, { modes }) => $.evolve({ modes }),
		ChangedOffline: ($, { offline }) => $.evolve({ offline }),
		PickedForceMode: ($, { value }) =>
			isSyncForceMode(value) ? $.run(SetForceMode.make({ mode: value })) : $.model,
	},
	subscriptions: () => [
		Subscription.make(
			'force-mode',
			zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
				Stream.map((mode) => SyncSettingsSectionMessage.ChangedForceMode({ mode })),
			),
		),
		Subscription.make(
			'modes',
			storeStream({
				subscribe: (changed) => tracker.onChange(() => changed()),
				read: () => tracker.getAllModes(),
			}).pipe(Stream.map((modes) => SyncSettingsSectionMessage.ChangedModes({ modes }))),
		),
		Subscription.make(
			'offline',
			storeStream({
				subscribe: (changed) => tracker.onOfflineChange(() => changed()),
				read: () => tracker.getOfflineCollections(),
			}).pipe(Stream.map((offline) => SyncSettingsSectionMessage.ChangedOffline({ offline }))),
		),
	],
	view: (h, { forceMode, modes, offline }) =>
		h.div.class('space-y-6').children(
			h.p
				.class('text-sm text-muted-foreground')
				.children(
					'These are advanced settings that control how Riptide queries data from the cloud. You probably don\'t want to mess with these. "Degraded" means your app is automatically falling back to polling-based sync, most often due to network issues.',
				),
			h.div.class('space-y-2').children(
				Label(h, { class: 'text-sm font-medium' }).children('Sync Path'),
				h.p
					.class('text-sm text-muted-foreground')
					.children('Dictates whether to use primary or fallback sync path.'),
				RadioGroup(h, {
					props: { value: forceMode, items: MODE_ITEMS.map(({ value }) => ({ value })) },
					onEmit: { Picked: ({ value }) => SyncSettingsSectionMessage.PickedForceMode({ value }) },
					view: (radioGroup) =>
						RadioGroupRoot(h, radioGroup, { class: 'flex flex-row gap-4' }).children(
							MODE_ITEMS.map((item) =>
								h.div
									.key(item.value)
									.class('flex items-center gap-2')
									.children(
										RadioGroupItem(h, radioGroup, { value: item.value, id: item.id }),
										Label(h, { class: 'text-sm font-normal cursor-pointer' })
											.attr('for', item.id)
											.children(item.label),
									),
							),
						),
				}),
			),
			h.div.class('space-y-2').children(
				Label(h, { class: 'text-sm font-medium' }).children('Collection Status'),
				h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1').children(
					Object.entries(modes).map(([name, mode]) => {
						const isOffline = offline.includes(name)
						const label = isOffline ? 'offline' : mode === 'query' ? 'degraded' : 'online'
						const colorClass = isOffline
							? 'text-destructive'
							: mode === 'query'
								? 'text-yellow-500'
								: 'text-green-500'
						return h.div
							.key(name)
							.class('flex justify-between gap-4')
							.children(
								h.span.class('text-muted-foreground').children(name),
								h.span.class(colorClass).children(label),
							)
					}),
				),
			),
		),
})
