import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { type LocalDaemonLaunchPhase, useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { describeHostState, hostAcceptsLaunch } from '@/lib/host-state'
import { hostStatsClockStream } from '@/lib/host-stats.ui'

import { LauncherHostStateNotice } from './LauncherHostStateNotice.ui'
import {
	type LauncherSelectedHostRead,
	launcherSelectedHostStream,
	localDaemonLaunchPhaseStream,
	resolveLauncherSelectedHost,
} from './useLauncherSelectedHost.ui'

type HostAlias = { readonly hostId: string; readonly displayName: string }

// The hook returned null until its query was ready: this is what the Model holds before the first read arrives.
export const PENDING_HOST_READ: LauncherSelectedHostRead = {
	...noLiveQueryRead(),
	status: 'loading',
	isLoading: true,
	isReady: false,
	isEnabled: true,
}

// The form's `hostId` value comes in as a prop.
export const LauncherHostStateNoticeWiredProps = Schema.Struct({
	hostId: Schema.NullOr(Schema.String),
})

export const LauncherHostStateNoticeWiredModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	hostRead: opaque<LauncherSelectedHostRead>(),
	aliases: opaque<ReadonlyArray<HostAlias> | undefined>(),
	localHostId: Schema.NullOr(Schema.String),
	localPhase: opaque<LocalDaemonLaunchPhase>(),
	nowMs: Schema.Number,
})

export const LauncherHostStateNoticeWiredMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedHost: { read: opaque<LauncherSelectedHostRead>() },
	ChangedHostAliases: { aliases: opaque<ReadonlyArray<HostAlias> | undefined>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedLocalDaemonLaunchPhase: { phase: opaque<LocalDaemonLaunchPhase>() },
	ChangedHostStatsClock: { nowMs: Schema.Number },
})

/**
 * `LauncherHostStateNoticeWired(h, { props: { hostId } })`: the notice under the composer when the selected host is
 * offline, starting, updating or removed. Draws nothing for an online host.
 */
export const LauncherHostStateNoticeWired = Html.component({
	name: 'LauncherHostStateNoticeWired',
	props: LauncherHostStateNoticeWiredProps,
	model: LauncherHostStateNoticeWiredModel,
	message: LauncherHostStateNoticeWiredMessage,
}).make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		hostRead: PENDING_HOST_READ,
		aliases: undefined,
		localHostId: readLocalHostIdState().localHostId,
		localPhase: useLocalDaemonLaunchStore.getState().phase,
		// The hook's `initialData`.
		nowMs: Date.now(),
	}),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedHost: ($, { read }) => $.evolve({ hostRead: read }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedLocalDaemonLaunchPhase: ($, { phase }) => $.evolve({ localPhase: phase }),
		ChangedHostStatsClock: ($, { nowMs }) => $.evolve({ nowMs }),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => LauncherHostStateNoticeWiredMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('host', [model.userId, props.hostId], ([userId, hostId]) =>
			launcherSelectedHostStream(userId, hostId).pipe(
				Stream.map((read) => LauncherHostStateNoticeWiredMessage.ChangedHost({ read })),
			),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((result) =>
					LauncherHostStateNoticeWiredMessage.ChangedHostAliases({ aliases: result.data }),
				),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => LauncherHostStateNoticeWiredMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make(
			'local-daemon-launch-phase',
			localDaemonLaunchPhaseStream().pipe(
				Stream.map((phase) => LauncherHostStateNoticeWiredMessage.ChangedLocalDaemonLaunchPhase({ phase })),
			),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(
				Stream.map((nowMs) => LauncherHostStateNoticeWiredMessage.ChangedHostStatsClock({ nowMs })),
			),
		),
	],
	view: (h, model) => {
		const host = resolveLauncherSelectedHost({
			hostId: h.props.hostId,
			hostRead: model.hostRead,
			aliases: model.aliases,
			localHostId: model.localHostId,
			localPhase: model.localPhase,
			nowMs: model.nowMs,
		})
		if (!host) {
			return h.text('')
		}
		const { notice } = describeHostState({ ...host, acceptsLaunch: hostAcceptsLaunch(host) })
		if (!notice) {
			return h.text('')
		}
		return LauncherHostStateNotice(h, { state: host.state, message: notice })
	},
})
