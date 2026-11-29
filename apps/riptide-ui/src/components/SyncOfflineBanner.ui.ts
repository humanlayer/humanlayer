import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import { SETTINGS_SECTION_PATHS } from '@/components/settings/settings-sections'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'

const NO_COLLECTIONS: ReadonlyArray<string> = []

const SyncOfflineBannerMessage = UiSchema.TaggedEnum({
	ChangedOfflineCollections: { offlineCollections: Schema.Array(Schema.String) },
	ClickedViewDiagnostics: {},
})

// `navigateToSettings(navigate, 'sync')`.
const ViewDiagnostics = Command.make('app/sync-offline-banner/ViewDiagnostics', {}, () =>
	navigate({ to: SETTINGS_SECTION_PATHS.sync }).pipe(Effect.as(Component.noop)),
)

// The tracker's offline collections now and after each change (`tracker.onOfflineChange` + `getOfflineCollections`).
const offlineCollectionsStream = () =>
	bridgeStream(SyncInternalBridge).pipe(
		Stream.switchMap((internal) =>
			internal === null
				? Stream.make(NO_COLLECTIONS)
				: storeStream({
						subscribe: (changed) => internal.tracker.onOfflineChange(() => changed()),
						read: () => internal.tracker.getOfflineCollections(),
					}),
		),
	)

/**
 * Persistent banner displayed when any sync collection is fully offline —
 * meaning both Electric SQL and query-driven sync are failing simultaneously.
 *
 * Subscribes to the CollectionHealthTracker's offline state so it re-renders only when offline collections change.
 *
 * "View diagnostics" navigates to the Sync settings route.
 */
export const SyncOfflineBanner = Html.component({
	name: 'SyncOfflineBanner',
	props: Schema.Struct({}),
	model: Schema.Struct({ offlineCollections: Schema.Array(Schema.String) }),
	message: SyncOfflineBannerMessage,
}).make({
	init: ($) => $.set({ offlineCollections: NO_COLLECTIONS }),
	update: {
		ChangedOfflineCollections: ($, { offlineCollections }) => $.evolve({ offlineCollections }),
		ClickedViewDiagnostics: ($) => $.run(ViewDiagnostics.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'offline-collections',
			offlineCollectionsStream().pipe(
				Stream.map((offlineCollections) =>
					SyncOfflineBannerMessage.ChangedOfflineCollections({ offlineCollections }),
				),
			),
		),
	],
	view: (h, model) => {
		const { offlineCollections } = model
		if (offlineCollections.length === 0) {
			return h.text('')
		}
		const subject =
			offlineCollections.length === 1 ? offlineCollections[0] : `${offlineCollections.length} collections`
		return h.div
			.attrs({ role: 'alert' })
			.class(
				'flex items-center justify-between gap-3 px-4 py-2 bg-destructive/10 border-b border-destructive/20 text-destructive text-sm',
			)
			.children(
				h.div
					.class('flex min-w-0 items-center gap-2')
					.children(
						Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4 shrink-0' }),
						h.span
							.class('min-w-0')
							.children(`Sync offline for ${subject}. Data may be stale until connectivity is restored.`),
					),
				h.button
					.attrs({ type: 'button' })
					.class('shrink-0 underline underline-offset-2 hover:no-underline font-medium')
					.on('click', SyncOfflineBannerMessage.ClickedViewDiagnostics())
					.children('View diagnostics'),
			)
	},
})
