import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import { HostPressureNotice } from '@/components/host-stats/HostStatsMeters.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import {
	formatGb,
	formatProcessGroupName,
	formatRunningSessions,
	getHostPressure,
	heaviestByMemory,
} from '@/lib/host-stats'
import { hostStatsClockStream } from '@/lib/host-stats.ui'

type HostAlias = { readonly hostId: string; readonly displayName: string }

const hostsStream = (userId: string | null) =>
	syncLiveQueryStream((q, sync) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: sync.onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.user_id, userId))
			.select(({ hosts }) => ({
				host_id: hosts.host_id,
				host_name: hosts.host_name,
				status: hosts.status,
				machine: hosts.machine,
				stats: hosts.stats,
			}))
	})

type HostsRead = Stream.Success<ReturnType<typeof hostsStream>>

// The form's `hostId` value comes in as a prop, and the pick of another host goes out as an event.
export const LauncherHostPressureNoticeWiredProps = Schema.Struct({
	hostId: Schema.NullOr(Schema.String),
})

export const LauncherHostPressureNoticeWiredModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	hostsRead: opaque<HostsRead>(),
	aliases: opaque<ReadonlyArray<HostAlias> | undefined>(),
	nowMs: Schema.Number,
	hostStatsEnabled: Schema.Boolean,
})

export const LauncherHostPressureNoticeWiredMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedHosts: { read: opaque<HostsRead>() },
	ChangedHostAliases: { aliases: opaque<ReadonlyArray<HostAlias> | undefined>() },
	ChangedHostStatsClock: { nowMs: Schema.Number },
	ChangedHostStatsEnabled: { enabled: Schema.Boolean },
	ClickedUseAlternativeHost: { hostId: Schema.String },
})

export const LauncherHostPressureNoticeWiredEvents = UiSchema.TaggedEnum({
	PickedAlternativeHost: { hostId: Schema.String },
})

/**
 * `LauncherHostPressureNoticeWired(h, { props: { hostId }, onEmit: { PickedAlternativeHost: ({ hostId }) => msg } })`:
 * a notice when the selected host is low on memory, with a button for the online host with the most room.
 */
export const LauncherHostPressureNoticeWired = Html.component({
	name: 'LauncherHostPressureNoticeWired',
	props: LauncherHostPressureNoticeWiredProps,
	model: LauncherHostPressureNoticeWiredModel,
	message: LauncherHostPressureNoticeWiredMessage,
	events: LauncherHostPressureNoticeWiredEvents,
}).make({
	init: () => ({
		userId: null,
		hostsRead: noLiveQueryRead(),
		aliases: undefined,
		// The hook's `initialData`.
		nowMs: Date.now(),
		hostStatsEnabled: useSettingsStore.getState().hostStatsEnabled,
	}),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedHosts: ($, { read }) => $.evolve({ hostsRead: read }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedHostStatsClock: ($, { nowMs }) => $.evolve({ nowMs }),
		ChangedHostStatsEnabled: ($, { enabled }) => $.evolve({ hostStatsEnabled: enabled }),
		ClickedUseAlternativeHost: ($, { hostId }) =>
			$.emit(LauncherHostPressureNoticeWiredEvents.PickedAlternativeHost({ hostId })),
	},
	subscriptions: ($) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => LauncherHostPressureNoticeWiredMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('hosts', [$.model.userId], ([userId]) =>
			hostsStream(userId).pipe(
				Stream.map((read) => LauncherHostPressureNoticeWiredMessage.ChangedHosts({ read })),
			),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((result) =>
					LauncherHostPressureNoticeWiredMessage.ChangedHostAliases({ aliases: result.data }),
				),
			),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(
				Stream.map((nowMs) => LauncherHostPressureNoticeWiredMessage.ChangedHostStatsClock({ nowMs })),
			),
		),
		Subscription.make(
			'host-stats-enabled',
			zustandStream(useSettingsStore, (state) => state.hostStatsEnabled).pipe(
				Stream.map((enabled) => LauncherHostPressureNoticeWiredMessage.ChangedHostStatsEnabled({ enabled })),
			),
		),
	],
	view: (h, model) => {
		const { hostsRead, aliases, nowMs } = model
		const selectedId = h.props.hostId
		if (!model.hostStatsEnabled || !selectedId) {
			return h.text('')
		}
		const nameFor = (id: string) =>
			aliases?.find((alias) => alias.hostId === id)?.displayName ??
			hostsRead.data?.find((host) => host.host_id === id)?.host_name ??
			id.substring(0, 6)

		const selected = hostsRead.data?.find((host) => host.host_id === selectedId)
		if (!selected) {
			return h.text('')
		}
		const pressure = getHostPressure(selected.stats, selected.machine, nowMs)
		if (!pressure || pressure.memLevel === 'ok') {
			return h.text('')
		}

		const alternative = (hostsRead.data ?? [])
			.flatMap((host) => {
				if (host.host_id === selectedId || host.status !== 'online') {
					return []
				}
				const candidate = getHostPressure(host.stats, host.machine, nowMs)
				return candidate && candidate.memLevel === 'ok' ? [{ id: host.host_id, memPct: candidate.memPct }] : []
			})
			.sort((a, b) => a.memPct - b.memPct)[0]
		const heaviest = heaviestByMemory(pressure.topProcesses)
		const heaviestDetail = heaviest
			? ` Most memory: ${formatProcessGroupName(heaviest)}, ${formatGb(heaviest.memBytes)}.`
			: ''

		return HostPressureNotice(h, {
			level: pressure.memLevel,
			title: `${nameFor(selectedId)} is low on memory`,
			detail: `${pressure.memPct}% of memory used · ${formatRunningSessions(pressure.sessionCount)}. A new session here may run slowly or fail to start.${heaviestDetail}`,
			actions: alternative
				? [
						Button(h, {
							type: 'button',
							size: 'sm',
							variant: 'outline',
							class: 'h-6 rounded-none font-mono text-[10px] uppercase tracking-wider',
						})
							.on(
								'click',
								LauncherHostPressureNoticeWiredMessage.ClickedUseAlternativeHost({
									hostId: alternative.id,
								}),
							)
							.children(`Use ${nameFor(alternative.id)} instead`),
					]
				: undefined,
		})
	},
})
