import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq, type InitialQueryBuilder, type QueryBuilder } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { getHostPressure } from '@/lib/host-stats'
import { hostStatsClockStream } from '@/lib/host-stats.ui'

import { HostPressureBadge } from './HostPressureBadge.ui'

const hostQuery = (q: InitialQueryBuilder, sync: SyncContextValue, hostId: string) =>
	q
		.from({ hosts: sync.onlineHostsCollection })
		.where(({ hosts }) => eq(hosts.host_id, hostId))
		.select(({ hosts }) => ({
			host_id: hosts.host_id,
			machine: hosts.machine,
			stats: hosts.stats,
			status: hosts.status,
		}))

type ContextOf<Q> = Q extends QueryBuilder<infer C> ? C : never
type HostRead = LiveQueryRead<ContextOf<ReturnType<typeof hostQuery>>>

const WiredHostPressureBadgeMessage = UiSchema.TaggedEnum({
	ChangedHost: { read: opaque<HostRead>() },
	Ticked: { nowMs: Schema.Number },
	ChangedHostStatsEnabled: { enabled: Schema.Boolean },
})

export const WiredHostPressureBadgeProps = Schema.Struct({
	hostId: Schema.String,
	hostName: Schema.String,
})

// `WiredHostPressureBadge(h, { props: { hostId, hostName } })`: the host's pressure badge, drawn only while the host
// stats setting is on and the host is online with a fresh sample. Draws nothing otherwise.
export const WiredHostPressureBadge = Html.component({
	name: 'WiredHostPressureBadge',
	props: WiredHostPressureBadgeProps,
	model: Schema.Struct({
		read: opaque<HostRead>(),
		nowMs: Schema.Number,
		hostStatsEnabled: Schema.Boolean,
	}),
	message: WiredHostPressureBadgeMessage,
}).make({
	init: () => ({
		read: noLiveQueryRead<ContextOf<ReturnType<typeof hostQuery>>>(),
		nowMs: Date.now(),
		hostStatsEnabled: useSettingsStore.getState().hostStatsEnabled,
	}),
	update: {
		ChangedHost: ($, { read }) => $.evolve({ read }),
		Ticked: ($, { nowMs }) => $.evolve({ nowMs }),
		ChangedHostStatsEnabled: ($, { enabled }) => $.evolve({ hostStatsEnabled: enabled }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('host', [props.hostId], ([hostId]) =>
			syncLiveQueryStream((q, sync) => hostQuery(q, sync, hostId)).pipe(
				Stream.map((read) => WiredHostPressureBadgeMessage.ChangedHost({ read })),
			),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(Stream.map((nowMs) => WiredHostPressureBadgeMessage.Ticked({ nowMs }))),
		),
		Subscription.make(
			'host-stats-enabled',
			zustandStream(useSettingsStore, (state) => state.hostStatsEnabled).pipe(
				Stream.map((enabled) => WiredHostPressureBadgeMessage.ChangedHostStatsEnabled({ enabled })),
			),
		),
	],
	view: (h, model) => {
		const host = model.read.data?.[0]
		if (!model.hostStatsEnabled || !host || host.status !== 'online') {
			return h.text('')
		}
		const pressure = getHostPressure(host.stats, host.machine, model.nowMs)
		if (!pressure) {
			return h.text('')
		}
		return HostPressureBadge(h, { props: { hostName: h.props.hostName, pressure } })
	},
})
