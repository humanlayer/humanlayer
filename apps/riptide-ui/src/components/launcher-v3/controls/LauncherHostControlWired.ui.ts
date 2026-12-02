import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { OnlineHost } from '@humanlayer/db/tables/online-hosts'
import { usageLimitsForAgent } from '@humanlayer/schemas/zod/host/usage-limits'
import type { AgentOption } from '@humanlayer/ui/constants/agents'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'

import { buildNavigationDeepLink } from '@/domains/deep-links/handler'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { navigate } from '@/effect-ui/router.ui'
import {
	isLocalDaemonStarting,
	type LocalDaemonLaunchPhase,
	useLocalDaemonLaunchStore,
} from '@/hooks/stores/localDaemonLaunchStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { guardCodingAgentSetup } from '@/hooks/use-coding-agent-setup-guard.ui'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'
import { deriveHostState, sortHostsByState } from '@/lib/host-state'
import { getHostPressure } from '@/lib/host-stats'
import { hostStatsClockStream } from '@/lib/host-stats.ui'
import { openCloudUrl } from '@/lib/url-opener'
import { isTauri } from '@/lib/utils'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'
import { getCloudOrigin } from '@/utils/artifact-links'

import { LauncherHostControl, type LauncherHostControlState, type LauncherHostOption } from './LauncherHostControl.ui'

export type LauncherHostRow = Pick<
	OnlineHost,
	| 'host_id'
	| 'host_name'
	| 'last_seen'
	| 'status'
	| 'update_state'
	| 'machine'
	| 'stats'
	| 'coding_agent_usage_limits'
	| 'capabilities'
>

/** The hosts the control offers: the online hosts of the user with their state, pressure and the least pressured marked. */
export function launcherHostOptionsOf({
	rows,
	aliases,
	agent,
	localHostId,
	localPhase,
	nowMs,
	hostStatsEnabled,
}: {
	rows: readonly LauncherHostRow[]
	aliases: ReadonlyArray<{ hostId: string; displayName: string }> | undefined
	agent: LauncherV3FormValues['agent']
	localHostId: string | null
	localPhase: LocalDaemonLaunchPhase
	nowMs: number
	hostStatsEnabled: boolean
}): LauncherHostOption[] {
	const options: LauncherHostOption[] = rows.flatMap((host) =>
		host.host_id && !isAttachedSessionsOnly(host)
			? [
					{
						id: host.host_id,
						label:
							aliases?.find((alias) => alias.hostId === host.host_id)?.displayName ??
							host.host_name ??
							host.host_id.substring(0, 6),
						isLocal: host.host_id === localHostId,
						usageLimits: usageLimitsForAgent(agent, host.coding_agent_usage_limits),
						state: deriveHostState({ host, isLocal: host.host_id === localHostId, localPhase, nowMs }),
						registered: true,
						recommended: false,
						pressure: hostStatsEnabled ? getHostPressure(host.stats, host.machine, nowMs) : null,
					},
				]
			: [],
	)
	if (localHostId && isLocalDaemonStarting(localPhase) && !rows.some((host) => host.host_id === localHostId)) {
		options.push({
			id: localHostId,
			label: 'This device',
			isLocal: true,
			state: 'starting',
			registered: false,
		})
	}
	const measured = options.filter((option) => option.state === 'online' && option.pressure)
	const leastPressured =
		measured.length > 1
			? measured.reduce((best, option) =>
					(option.pressure?.memPct ?? 100) < (best.pressure?.memPct ?? 100) ? option : best,
				)
			: undefined
	return sortHostsByState(options.map((option) => ({ ...option, recommended: option.id === leastPressured?.id })))
}

const hostsStream = (userId: string | null) =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.user_id, userId))
			.select(({ hosts }) => ({
				host_id: hosts.host_id,
				host_name: hosts.host_name,
				last_seen: hosts.last_seen,
				status: hosts.status,
				update_state: hosts.update_state,
				machine: hosts.machine,
				stats: hosts.stats,
				coding_agent_usage_limits: hosts.coding_agent_usage_limits,
				capabilities: hosts.capabilities,
			}))
			.orderBy(({ hosts }) => hosts.host_name, 'asc')
	})

type HostsRead = Stream.Success<ReturnType<typeof hostsStream>>

type HostAliases = Stream.Success<ReturnType<typeof hostAliasesStream>>['data']

// The hook was not ready until its query answered: this is what the Model holds before the first read arrives.
const PENDING_HOSTS_READ: HostsRead = {
	...noLiveQueryRead(),
	status: 'loading',
	isLoading: true,
	isReady: false,
	isEnabled: true,
}

// The form's `hostId`, `agent` and `provider` values come in as props.
export const LauncherHostControlWiredProps = Schema.Struct({
	hostId: Schema.NullOr(Schema.String),
	agent: opaque<AgentOption>(),
	provider: opaque<ProviderOption>(),
	disabled: Schema.optional(Schema.Boolean),
})
type Props = typeof LauncherHostControlWiredProps.Type

// What the control asks of the form:
//   ChangedHost  the form clears `excludedRepositoryLocalPaths` and `defaultLaunchRepositoryLocalPath` (to `[]` and
//                `null`), then sets `hostId`.
//   Blurred      the form blurs `hostId`.
export const LauncherHostControlWiredEvents = UiSchema.TaggedEnum({
	ChangedHost: { hostId: Schema.String },
	Blurred: {},
})

const LauncherHostControlWiredMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedHosts: { read: opaque<HostsRead>() },
	ChangedHostAliases: { aliases: opaque<HostAliases>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedLocalDaemonLaunchPhase: { phase: opaque<LocalDaemonLaunchPhase>() },
	ChangedHostStatsClock: { nowMs: Schema.Number },
	ChangedHostStatsEnabled: { enabled: Schema.Boolean },
	PickedHostControl: { hostId: Schema.String },
	RequestedOpenDaemonSettingsControl: {},
	RequestedLaunchDesktopAppControl: {},
	RequestedDownloadDesktopAppControl: {},
	BlurredControl: {},
	ContinuedAfterSetupGuard: { hostId: Schema.String },
})
type Message = typeof LauncherHostControlWiredMessage.Type

const Model = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	hostsRead: opaque<HostsRead>(),
	aliases: opaque<HostAliases>(),
	localHostId: Schema.NullOr(Schema.String),
	localPhase: opaque<LocalDaemonLaunchPhase>(),
	nowMs: Schema.Number,
	hostStatsEnabled: Schema.Boolean,
})
type Model = typeof Model.Type

// `navigate({ to: '/settings/daemons' })`.
const OpenDaemonSettings = Command.make('app/launcherV3/OpenDaemonSettings', {}, () =>
	navigate({ to: '/settings/daemons' }).pipe(Effect.as(Component.noop)),
)

// `window.location.href = buildNavigationDeepLink('/tasks/new')`.
const LaunchDesktopApp = Command.make('app/launcherV3/LaunchDesktopApp', {}, () =>
	Effect.sync(() => {
		window.location.href = buildNavigationDeepLink('/tasks/new')
	}).pipe(Effect.as(Component.noop)),
)

const DownloadDesktopApp = Command.make('app/launcherV3/DownloadDesktopApp', {}, () =>
	Effect.sync(() => {
		const cloudOrigin = getCloudOrigin()
		if (!cloudOrigin) {
			openCloudUrl(undefined)
			return
		}
		window.open(`${cloudOrigin}/install`, '_blank', 'noopener')
	}).pipe(Effect.as(Component.noop)),
)

// `guardSetup(...)`: `onContinue` may run at once or after the setup dialog, so the Command stays open until then.
const GuardCodingAgentSetup = Command.make(
	'app/launcherV3/GuardHostSetup',
	{
		args: {
			agent: Schema.Literals(['codelayer', 'fold']),
			provider: opaque<ProviderOption>(),
			host: opaque<{ id: string; name: string; isColocated: boolean }>(),
			hostId: Schema.String,
		},
		stream: true,
	},
	({ agent, provider, host, hostId }) =>
		Stream.callback<Message>((queue) =>
			guardCodingAgentSetup({
				agent,
				provider,
				host,
				onContinue: () => {
					Queue.offerUnsafe(queue, LauncherHostControlWiredMessage.ContinuedAfterSetupGuard({ hostId }))
					Queue.endUnsafe(queue)
				},
				onCancel: () => {
					Queue.endUnsafe(queue)
				},
			}),
		),
)

const hostsOf = (model: Model, props: Props): LauncherHostOption[] =>
	launcherHostOptionsOf({
		rows: model.hostsRead.data ?? [],
		aliases: model.aliases,
		agent: props.agent,
		localHostId: model.localHostId,
		localPhase: model.localPhase,
		nowMs: model.nowMs,
		hostStatsEnabled: model.hostStatsEnabled,
	})

const stateOf = (model: Model, hosts: readonly LauncherHostOption[]): LauncherHostControlState => {
	if (!model.hostsRead.isReady) {
		return { status: 'loading' }
	}
	if (hosts.length === 0) {
		return { status: 'empty' }
	}
	return { status: 'available', hosts }
}

/**
 * `LauncherHostControlWired(h, { props: { hostId, agent, provider, disabled? }, onEmit: { ChangedHost: ({ hostId }) =>
 * msg, Blurred: () => msg } })`: the host menu of the launcher, with the online hosts of the user, their state and
 * pressure, and the coding agent setup guard. See `LauncherHostControlWiredEvents` for what the form does with each event.
 */
export const LauncherHostControlWired = Html.component({
	name: 'LauncherHostControlWired',
	props: LauncherHostControlWiredProps,
	model: Model,
	message: LauncherHostControlWiredMessage,
	events: LauncherHostControlWiredEvents,
	restore: false,
}).make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		hostsRead: PENDING_HOSTS_READ,
		aliases: undefined,
		localHostId: readLocalHostIdState().localHostId,
		localPhase: useLocalDaemonLaunchStore.getState().phase,
		// The hook's `initialData`.
		nowMs: Date.now(),
		hostStatsEnabled: useSettingsStore.getState().hostStatsEnabled,
	}),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedHosts: ($, { read }) => $.evolve({ hostsRead: read }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedLocalDaemonLaunchPhase: ($, { phase }) => $.evolve({ localPhase: phase }),
		ChangedHostStatsClock: ($, { nowMs }) => $.evolve({ nowMs }),
		ChangedHostStatsEnabled: ($, { enabled }) => $.evolve({ hostStatsEnabled: enabled }),
		PickedHostControl: ($, { hostId }) => {
			const nextHost = hostsOf($.model, $.props).find(({ id }) => id === hostId)
			const { agent, provider } = $.props
			if (!nextHost) {
				return $.model
			}
			if (agent !== 'codelayer' && agent !== 'fold') {
				return $.emit(LauncherHostControlWiredEvents.ChangedHost({ hostId }))
			}
			return $.run(
				GuardCodingAgentSetup.make({
					agent,
					provider,
					host: { id: nextHost.id, name: nextHost.label, isColocated: nextHost.isLocal },
					hostId,
				}),
			)
		},
		ContinuedAfterSetupGuard: ($, { hostId }) =>
			hostsOf($.model, $.props).some(({ id }) => id === hostId)
				? $.emit(LauncherHostControlWiredEvents.ChangedHost({ hostId }))
				: $.model,
		RequestedOpenDaemonSettingsControl: ($) => $.run(OpenDaemonSettings.make()),
		RequestedLaunchDesktopAppControl: ($) => $.run(LaunchDesktopApp.make()),
		RequestedDownloadDesktopAppControl: ($) => $.run(DownloadDesktopApp.make()),
		BlurredControl: ($) => $.emit(LauncherHostControlWiredEvents.Blurred()),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => LauncherHostControlWiredMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('hosts', [model.userId], ([userId]) =>
			hostsStream(userId).pipe(Stream.map((read) => LauncherHostControlWiredMessage.ChangedHosts({ read }))),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((result) => LauncherHostControlWiredMessage.ChangedHostAliases({ aliases: result.data })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => LauncherHostControlWiredMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make(
			'local-daemon-launch-phase',
			zustandStream(useLocalDaemonLaunchStore, (state) => state.phase).pipe(
				Stream.map((phase) => LauncherHostControlWiredMessage.ChangedLocalDaemonLaunchPhase({ phase })),
			),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(
				Stream.map((nowMs) => LauncherHostControlWiredMessage.ChangedHostStatsClock({ nowMs })),
			),
		),
		Subscription.make(
			'host-stats-enabled',
			zustandStream(useSettingsStore, (state) => state.hostStatsEnabled).pipe(
				Stream.map((enabled) => LauncherHostControlWiredMessage.ChangedHostStatsEnabled({ enabled })),
			),
		),
	],
	view: (h, model) =>
		LauncherHostControl(h, {
			props: {
				state: stateOf(model, hostsOf(model, h.props)),
				selectedHostId: h.props.hostId,
				isDesktopApp: isTauri(),
				disabled: h.props.disabled,
			},
			onEmit: {
				Picked: ({ hostId }) => LauncherHostControlWiredMessage.PickedHostControl({ hostId }),
				RequestedOpenDaemonSettings: () => LauncherHostControlWiredMessage.RequestedOpenDaemonSettingsControl(),
				RequestedLaunchDesktopApp: () => LauncherHostControlWiredMessage.RequestedLaunchDesktopAppControl(),
				RequestedDownloadDesktopApp: () => LauncherHostControlWiredMessage.RequestedDownloadDesktopAppControl(),
				Blurred: () => LauncherHostControlWiredMessage.BlurredControl(),
			},
		}),
})
