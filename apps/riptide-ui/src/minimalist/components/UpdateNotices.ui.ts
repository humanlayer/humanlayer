import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Download } from 'lucide'

import { readRouter } from '@/effect-ui/router.ui'
import { outdatedHostsStream } from '@/hooks/live-queries/use-outdated-hosts.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'
import { buildConfig } from '@/lib/config'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import { UpdateDialog } from './UpdateDialog.ui'

// The frame remounts when you pass through a standard page; announce each version once.
export const announced = new Set<string>()

// -- The app update toast ----------------------------------------------------------------------------------------------

const UpdateToastMessage = UiSchema.TaggedEnum({
	AnnouncedCriticalUpdate: {},
	AnnouncedUpdate: { version: Schema.String, view: opaque<() => void>() },
	ClickedViewUpdate: {},
})

// The toast's View button runs outside the component, so it offers into the stream this Command holds open.
const AnnounceUpdate = Command.make(
	'app/update-notices/AnnounceUpdate',
	{ args: { version: Schema.String, critical: Schema.Boolean }, stream: true },
	({ version, critical }) =>
		Stream.callback<typeof UpdateToastMessage.Type>((queue) =>
			Effect.sync(() => {
				if (announced.has(version)) {
					return
				}
				announced.add(version)
				if (critical) {
					Queue.offerUnsafe(queue, UpdateToastMessage.AnnouncedCriticalUpdate())
					return
				}
				Queue.offerUnsafe(
					queue,
					UpdateToastMessage.AnnouncedUpdate({
						version,
						view: () => {
							Queue.offerUnsafe(queue, UpdateToastMessage.ClickedViewUpdate())
						},
					}),
				)
			}),
		),
)

/** Announces an app update once per version: the update dialog for a critical one, a toast with View otherwise. Draws nothing. */
const UpdateToast = Html.component({
	name: 'UpdateToast',
	props: Schema.Struct({ version: Schema.String, critical: Schema.Boolean }),
	model: Schema.Struct({}),
	message: UpdateToastMessage,
}).make({
	init: ($) => $.set({}).run(AnnounceUpdate.make({ version: $.props.version, critical: $.props.critical })),
	update: {
		AnnouncedCriticalUpdate: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
		AnnouncedUpdate: ($, { version, view }) =>
			$.send(
				UiProvider,
				UiStateMessage.ShowedToast({
					text: `HumanLayer ${version} is ready to install`,
					action: { label: 'View', run: view },
				}),
			),
		ClickedViewUpdate: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
	},
	view: (h) => h.text(''),
})

const UpdateToastGate = Html.component({
	name: 'UpdateToastGate',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({}),
	reads: { updates: UpdateProvider },
}).make({
	init: () => ({}),
	update: {},
	view: (h) => {
		const { update, urgency } = h.reads.updates
		return update
			? UpdateToast(h, {
					key: update.version,
					props: { version: update.version, critical: urgency === 'critical' },
				})
			: h.text('')
	},
})

const UpdateDialogGate = Html.component({
	name: 'UpdateDialogGate',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({}),
	reads: { updates: UpdateProvider },
}).make({
	init: () => ({}),
	update: {},
	view: (h) => {
		const { update, updateModalOpen } = h.reads.updates
		return update && updateModalOpen ? UpdateDialog(h, { props: {} }) : h.text('')
	},
})

// -- The daemon notice -------------------------------------------------------------------------------------------------

const DaemonNoticeMessage = UiSchema.TaggedEnum({ CompletedNoticeDaemons: {} })

const NoticeDaemons = Command.make('app/update-notices/NoticeDaemons', {}, () =>
	Effect.sync(() => {
		useSettingsStore.getState().setLastNoticedAppVersion(buildConfig.version)
		return DaemonNoticeMessage.CompletedNoticeDaemons()
	}),
)

const openDaemonSettings = () => {
	void readRouter().navigate({ to: '/settings/daemons' })
}

/** Tells you once that daemons run an older version than this app, and remembers that it did. Draws nothing. */
const DaemonNotice = Html.component({
	name: 'DaemonNotice',
	props: Schema.Struct({ count: Schema.Number }),
	model: Schema.Struct({}),
	message: DaemonNoticeMessage,
}).make({
	init: ($) => $.set({}).run(NoticeDaemons.make({})),
	update: {
		CompletedNoticeDaemons: ($) =>
			$.send(
				UiProvider,
				UiStateMessage.ShowedToast({
					text:
						$.props.count === 1
							? '1 daemon runs an older version than this app'
							: `${$.props.count} daemons run an older version than this app`,
					action: { label: 'View', run: openDaemonSettings },
				}),
			),
	},
	view: (h) => h.text(''),
})

const DaemonNoticeGateMessage = UiSchema.TaggedEnum({
	ChangedNoticed: { noticed: Schema.Boolean },
	ChangedOutdatedHosts: { count: Schema.Number, isReady: Schema.Boolean },
})

const isNoticed = (version: string | null) => version === buildConfig.version

const DaemonNoticeGate = Html.component({
	name: 'DaemonNoticeGate',
	props: Schema.Struct({}),
	model: Schema.Struct({ noticed: Schema.Boolean, count: Schema.Number, isReady: Schema.Boolean }),
	message: DaemonNoticeGateMessage,
}).make({
	init: () => ({ noticed: isNoticed(useSettingsStore.getState().lastNoticedAppVersion), count: 0, isReady: false }),
	update: {
		ChangedNoticed: ($, { noticed }) => $.evolve({ noticed }),
		ChangedOutdatedHosts: ($, { count, isReady }) => $.evolve({ count, isReady }),
	},
	subscriptions: () => [
		Subscription.make(
			'noticed',
			zustandStream(useSettingsStore, (state) => isNoticed(state.lastNoticedAppVersion)).pipe(
				Stream.map((noticed) => DaemonNoticeGateMessage.ChangedNoticed({ noticed })),
			),
		),
		Subscription.make(
			'outdated-hosts',
			outdatedHostsStream().pipe(
				Stream.map(({ outdatedHosts, isReady }) => ({ count: outdatedHosts.length, isReady })),
				Stream.changesWith((a, b) => a.count === b.count && a.isReady === b.isReady),
				Stream.map(({ count, isReady }) => DaemonNoticeGateMessage.ChangedOutdatedHosts({ count, isReady })),
			),
		),
	],
	view: (h, { noticed, count, isReady }) =>
		!noticed && isReady && count > 0 ? DaemonNotice(h, { props: { count } }) : h.text(''),
})

/**
 * App and daemon update notices for the minimalist frame: one toast each, and the update dialog. Returns the three
 * gates, which draw nothing until they have something to say, for the caller to spread into the element that holds
 * them. Needs an `UpdateProvider` and a `UiProvider` above it.
 *   h.div.children(WiredUpdateNotices(h))
 */
export const WiredUpdateNotices = <Msg>(h: Html.H<Msg>) => [
	UpdateToastGate(h, { props: {} }),
	UpdateDialogGate(h, { props: {} }),
	DaemonNoticeGate(h, { props: {} }),
]

// -- The sidebar line --------------------------------------------------------------------------------------------------

const UpdateLineMessage = UiSchema.TaggedEnum({ ClickedUpdateLine: {} })

/**
 * A sidebar footer line while an app update waits, so it outlasts the toast. Needs an `UpdateProvider` above it.
 *   UpdateLine(h, { props: {} })
 */
export const UpdateLine = Html.component({
	name: 'UpdateLine',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UpdateLineMessage,
	reads: { updates: UpdateProvider },
}).make({
	init: () => ({}),
	update: {
		ClickedUpdateLine: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
	},
	view: (h) => {
		const { update } = h.reads.updates
		if (!update) {
			return h.text('')
		}
		return h.button
			.attrs({ type: 'button' })
			.class('sync-line update-line')
			.on('click', UpdateLineMessage.ClickedUpdateLine())
			.children(Icon(h, 'Download', Download, { class: 'i sm', strokeWidth: 1.6 }), 'Update to ', update.version)
	},
})
