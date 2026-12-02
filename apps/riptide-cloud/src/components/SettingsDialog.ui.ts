import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { CollectionHealthTracker } from '@humanlayer/sync'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

type SyncModes = ReturnType<CollectionHealthTracker['getAllModes']>

const SyncForceMode = Schema.Literals(['auto', 'electric', 'query'])

const SYNC_MODE_ITEMS = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'electric', label: 'Force Electric' },
	{ value: 'query', label: 'Force Query' },
]

const isSyncForceMode = (value: string): value is typeof SyncForceMode.Type =>
	value === 'auto' || value === 'electric' || value === 'query'

const SettingsDialogMessage = UiSchema.TaggedEnum({
	ChangedIsOpen: { isOpen: Schema.Boolean },
	ChangedSyncForceMode: { mode: SyncForceMode },
	ChangedSyncModes: { modes: opaque<SyncModes>() },
	RequestedClose: {},
	PickedSyncForceMode: { mode: SyncForceMode },
})

// `close()` from the settings store.
const CloseSettings = Command.make('cloud/settings-dialog/CloseSettings', {}, () =>
	Effect.sync(() => {
		useSettingsStore.getState().close()
		return Component.noop
	}),
)

// `setSyncForceMode(value)` from the settings store.
const SetSyncForceMode = Command.make(
	'cloud/settings-dialog/SetSyncForceMode',
	{ args: { mode: SyncForceMode } },
	({ mode }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setSyncForceMode(mode)
			return Component.noop
		}),
)

// The tracker's modes now and after every change; none while there is no sync frame (where `useSyncInternal()` threw).
const syncModesStream = (): Stream.Stream<SyncModes> =>
	bridgeStream(SyncInternalBridge).pipe(
		Stream.switchMap((internal) =>
			internal === null
				? Stream.succeed<SyncModes>({})
				: storeStream({
						subscribe: (changed) => internal.tracker.onChange(() => changed()),
						read: () => internal.tracker.getAllModes(),
					}),
		),
	)

// The settings dialog: `SettingsDialog(h, { props: {} })`. It opens and closes through the settings store.
export const SettingsDialog = Html.component({
	name: 'CloudSettingsDialog',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isOpen: Schema.Boolean,
		syncForceMode: SyncForceMode,
		syncModes: opaque<SyncModes>(),
	}),
	message: SettingsDialogMessage,
	restore: false,
}).make({
	init: () => {
		const { isOpen, syncForceMode } = useSettingsStore.getState()
		return { isOpen, syncForceMode, syncModes: {} }
	},
	update: {
		ChangedIsOpen: ($, { isOpen }) => $.evolve({ isOpen }),
		ChangedSyncForceMode: ($, { mode }) => $.evolve({ syncForceMode: mode }),
		ChangedSyncModes: ($, { modes }) => $.evolve({ syncModes: modes }),
		RequestedClose: ($) => $.run(CloseSettings.make({})),
		PickedSyncForceMode: ($, { mode }) => $.run(SetSyncForceMode.make({ mode })),
	},
	subscriptions: () => [
		Subscription.make(
			'settings-dialog-open',
			zustandStream(useSettingsStore, (state) => state.isOpen).pipe(
				Stream.map((isOpen) => SettingsDialogMessage.ChangedIsOpen({ isOpen })),
			),
		),
		Subscription.make(
			'settings-dialog-force-mode',
			zustandStream(useSettingsStore, (state) => state.syncForceMode).pipe(
				Stream.map((mode) => SettingsDialogMessage.ChangedSyncForceMode({ mode })),
			),
		),
		Subscription.make(
			'settings-dialog-sync-modes',
			syncModesStream().pipe(Stream.map((modes) => SettingsDialogMessage.ChangedSyncModes({ modes }))),
		),
	],
	view: (h, model) =>
		Dialog(h, {
			props: { open: model.isOpen, initialFocus: false },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => SettingsDialogMessage.RequestedClose(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'sm:max-w-lg min-h-[30vh] max-h-[80vh] overflow-hidden flex flex-col',
					children: [
						DialogHeader(h).children(DialogTitle(h, dialog).children('Settings')),
						h.div.class('flex-1 overflow-y-auto space-y-6 mt-4').children(
							// Global Force Mode
							h.div.class('space-y-2').children(
								Label(h, { class: 'text-sm font-medium' }).children('Sync Mode Override'),
								Select(h, {
									props: { items: SYNC_MODE_ITEMS, value: model.syncForceMode },
									onEmit: {
										RequestedOpen: () => undefined,
										RequestedClose: () => undefined,
										Picked: ({ value }) =>
											isSyncForceMode(value)
												? SettingsDialogMessage.PickedSyncForceMode({ mode: value })
												: undefined,
									},
									view: (select) =>
										h.div.class('flex items-center justify-between gap-4').children(
											h.p
												.class('text-sm text-muted-foreground')
												.children(
													'Force all collections to use a specific sync backend. Auto uses Electric SQL with automatic fallback to query polling on errors.',
												),
											SelectContent(h, select, {
												children: SYNC_MODE_ITEMS.map((item) =>
													SelectItem(h, select, {
														value: item.value,
														children: [item.label],
													}),
												),
											}),
											SelectTrigger(h, select, {
												class: 'w-40',
												children: [SelectValue(h, select)],
											}),
										),
								}),
							),
							// Per-collection status table
							h.div.class('space-y-2').children(
								Label(h, { class: 'text-sm font-medium' }).children('Collection Status'),
								h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1').children(
									Object.entries(model.syncModes).map(([name, mode]) =>
										h.div
											.key(name)
											.class('flex justify-between gap-4')
											.children(
												h.span.class('text-muted-foreground').children(name),
												h.span
													.class(mode === 'query' ? 'text-yellow-500' : 'text-green-500')
													.children(mode),
											),
									),
								),
							),
						),
					],
				}) ?? View.text(''),
		}),
})
