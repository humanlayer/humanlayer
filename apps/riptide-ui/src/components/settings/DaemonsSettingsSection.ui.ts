import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { HostMachine } from '@humanlayer/db/tables/online-hosts'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getHumanLayerCliInstallCommand } from '@humanlayer/ui/lib/humanlayer-cli'
import { eq, type InitialQueryBuilder, type QueryBuilder } from '@tanstack/db'
import { formatDistanceToNowStrict } from 'date-fns'
import { Clock, Effect, Schema, Stream } from 'effect'
import { Check, Copy, Pencil, Terminal, Trash2, X } from 'lucide'
import { toast } from 'sonner'

import { getOnlineHostKey } from '@/collections/online-host-key'
import { HostActiveSessionsWired } from '@/components/host-stats/HostActiveSessionsWired.ui'
import { HostStatBar } from '@/components/host-stats/HostStatsMeters.ui'
import { HostTopProcesses } from '@/components/host-stats/HostTopProcesses.ui'
import { LaunchDaemonEntryPoint } from '@/components/launch-daemon/LaunchDaemonEntryPoint.ui'
import { LaunchDaemonModal } from '@/components/launch-daemon/LaunchDaemonModal.ui'
import type { SyncContextValue } from '@/components/providers/SyncProvider'
import { UsageLimitBars } from '@/components/usage-limits/UsageLimitBars.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { isHostOnlineStream } from '@/hooks/live-queries/use-is-host-online.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { getDeleteHostErrorDescription } from '@/hooks/use-delete-host'
import { deleteHost } from '@/hooks/use-delete-host.ui'
import { type HostAliasesResult, hostAliasesStream, upsertHostAlias } from '@/hooks/use-host-aliases.ui'
import { createInitialLaunchDaemonState, expireHostWait, type LaunchDaemonState } from '@/hooks/use-launch-daemon'
import {
	applyLaunchEvent,
	beginLaunch,
	canLaunchDaemon,
	hostOnlineIdentity,
	hostWaitExpiryStream,
	isLaunchDaemonRunning,
	launchDaemon,
	LaunchDaemonEvent,
	launchDaemonView,
	verifiedClaudePathStream,
} from '@/hooks/use-launch-daemon.ui'
import { requestHostUpdate } from '@/hooks/use-request-host-update.ui'
import { useDaemonCliStage, useTargetDaemonVersion } from '@/hooks/use-target-daemon-version'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { isAttachedSessionsOnly, mirroredAgentLabel } from '@/lib/daemon-version'
import {
	formatDuration,
	formatGb,
	formatGbShort,
	formatUptime,
	getHostPressure,
	historySpanMs,
	type HostPressure,
	type HostStatsSample,
	useHostStatsHistory,
} from '@/lib/host-stats'
import { hostStatsClockStream } from '@/lib/host-stats.ui'
import { canDeleteHost, getHostStatus } from '@/lib/host-status'
import {
	getHostUpdateState,
	hasOldSelfUpdater,
	isHostUpdatable,
	isUpdateStalled,
	OLD_UPDATER_STALLED_UPDATE_ERROR,
	STALLED_UPDATE_ERROR,
} from '@/lib/host-update'
import { isDesktop } from '@/lib/utils'

import { buildDaemonLaunchCommand } from './daemon-launch-command'
import { HostDeleteDialog } from './HostDeleteDialog.ui'
import { HostUpdateControl } from './HostUpdateControl.ui'
import { LocalDaemonSetting } from './LocalDaemonSetting.ui'

const SyncForceMode = Schema.Literals(['auto', 'electric', 'query'])

const GeneratedToken = Schema.Struct({ token: Schema.String, expiresAt: Schema.String })

const DeleteTarget = Schema.Struct({ hostId: Schema.String, displayName: Schema.String })

// Durable daemon registrations owned by the current user.
const hostsQuery = (q: InitialQueryBuilder, sync: SyncContextValue, userId: string) =>
	q
		.from({ hosts: sync.onlineHostsCollection })
		.where(({ hosts }) => eq(hosts.user_id, userId))
		.select(({ hosts }) => ({
			host_id: hosts.host_id,
			organization_id: hosts.organization_id,
			user_id: hosts.user_id,
			host_name: hosts.host_name,
			last_seen: hosts.last_seen,
			status: hosts.status,
			daemon_version: hosts.daemon_version,
			distribution: hosts.distribution,
			can_self_update: hosts.can_self_update,
			update_state: hosts.update_state,
			update_error: hosts.update_error,
			machine: hosts.machine,
			stats: hosts.stats,
			coding_agent_usage_limits: hosts.coding_agent_usage_limits,
			capabilities: hosts.capabilities,
		}))
		.orderBy(({ hosts }) => hosts.host_name, 'asc')

type ContextOf<Q> = Q extends QueryBuilder<infer C> ? C : never
type HostsRead = LiveQueryRead<ContextOf<ReturnType<typeof hostsQuery>>>
type Host = NonNullable<HostsRead['data']>[number]

const settingsOf = (state: ReturnType<typeof useSettingsStore.getState>) => ({
	syncForceMode: state.syncForceMode,
	hostStatsEnabled: state.hostStatsEnabled,
	localDaemonEnabled: state.localDaemonEnabled,
})
type Settings = ReturnType<typeof settingsOf>

const sameSettings = (left: Settings, right: Settings) =>
	left.syncForceMode === right.syncForceMode &&
	left.hostStatsEnabled === right.hostStatsEnabled &&
	left.localDaemonEnabled === right.localDaemonEnabled

const STATUS_PRESENTATION = {
	online: { label: 'Online', dotClass: 'bg-green-500', textClass: 'text-green-600' },
	stale: { label: 'Stale', dotClass: 'bg-yellow-500', textClass: 'text-yellow-600' },
	offline: { label: 'Offline', dotClass: 'bg-red-500', textClass: 'text-red-600' },
}

const launchCommandOf = (generatedToken: typeof GeneratedToken.Type | null): string =>
	generatedToken
		? buildDaemonLaunchCommand({
				remoteDaemonBuildType: import.meta.env.VITE_PUBLIC_REMOTE_DAEMON_BUILD_TYPE,
				token: generatedToken.token,
				uiBuildType: import.meta.env.VITE_PUBLIC_BUILD_TYPE,
			})
		: ''

const DaemonsSettingsSectionMessage = UiSchema.TaggedEnum({
	// What the providers, the stores and the live queries report.
	ChangedAuth: { userId: Schema.NullOr(Schema.String), organizationId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { userId: Schema.NullOr(Schema.String), dbOrganizationId: Schema.NullOr(Schema.String) },
	ChangedSettings: {
		syncForceMode: SyncForceMode,
		hostStatsEnabled: Schema.Boolean,
		localDaemonEnabled: Schema.Boolean,
	},
	ChangedHosts: { read: opaque<HostsRead>(), nowMs: Schema.Number },
	Ticked: { nowMs: Schema.Number },
	ChangedAliases: { aliases: opaque<HostAliasesResult>() },
	ChangedVerifiedClaudePath: { path: Schema.NullOr(Schema.String) },
	ChangedTargetHostOnline: { isOnline: Schema.Boolean },
	ExpiredHostWait: {},
	AppliedLaunchDaemonEvent: { event: opaque<LaunchDaemonEvent>() },
	// What the controls report.
	ClickedEditAlias: { hostId: Schema.String },
	UpdatedAliasValue: { value: Schema.String },
	PressedAliasKey: { key: Schema.Literals(['Enter', 'Escape']) },
	ClickedSaveAlias: {},
	ClickedCancelAlias: {},
	ClickedGenerateToken: {},
	ClickedCopyLaunchCommand: {},
	ClickedLaunchDaemonEntryPoint: {},
	ClickedDeleteHost: { hostId: Schema.String, displayName: Schema.String },
	// What the children report.
	RequestedUpdateHost: { hostId: Schema.String },
	RequestedCloseDeleteDialog: {},
	ConfirmedDeleteHost: {},
	RequestedOpenChangeLaunchModal: { open: Schema.Boolean },
	RequestedLaunchDaemon: {},
	RequestedResetLaunchDaemon: {},
	// What the Commands report.
	SucceededCreateLaunchToken: { token: Schema.String, expiresAt: Schema.String },
	FailedCreateLaunchToken: {},
	SucceededRequestHostUpdate: { hostId: Schema.String },
	FailedRequestHostUpdate: { hostId: Schema.String },
})

type Message = typeof DaemonsSettingsSectionMessage.Type

// `useUpsertHostAlias().mutate` with its two toasts.
const RenameHost = Command.make(
	'app/settings/RenameHost',
	{ args: { hostId: Schema.String, displayName: Schema.String } },
	(params) =>
		upsertHostAlias(params).pipe(
			Effect.match({
				onSuccess: () => toast.success('Host renamed'),
				onFailure: () => toast.error('Failed to rename host'),
			}),
			Effect.as(Component.noop),
		),
)

// `createLaunchTokenMutation.mutate({})`: onSuccess stored the token and toasted, onError toasted.
const CreateLaunchToken = Command.make('app/settings/CreateLaunchToken', {}, () =>
	Effect.suspend(() => mutate(readApi().queryClient.auth.daemon.launchToken.create.mutationOptions(), {})).pipe(
		Effect.tap(() => Effect.sync(() => toast.success('Launch token generated'))),
		Effect.tapError(() => Effect.sync(() => toast.error('Failed to generate launch token'))),
		Effect.match({
			onSuccess: (data): Message =>
				DaemonsSettingsSectionMessage.SucceededCreateLaunchToken({
					token: data.token,
					expiresAt: data.expiresAt,
				}),
			onFailure: (): Message => DaemonsSettingsSectionMessage.FailedCreateLaunchToken(),
		}),
	),
)

// `useCopyToClipboard` then the toast: the toast shows whether or not the clipboard accepted the text.
const CopyLaunchCommand = Command.make(
	'app/settings/CopyLaunchCommand',
	{ args: { command: Schema.String } },
	({ command }) =>
		Effect.promise(() => navigator.clipboard.writeText(command).catch(() => undefined)).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Copied to clipboard'))),
			Effect.as(Component.noop),
		),
)

// `requestHostUpdate.mutate({ hostId, version })` with its two toasts.
const RequestHostUpdate = Command.make(
	'app/settings/RequestHostUpdate',
	{ args: { hostId: Schema.String, version: Schema.String } },
	({ hostId, version }) =>
		requestHostUpdate({ hostId, version }).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Update requested'))),
			Effect.tapError(() =>
				Effect.sync(() => toast.error('Could not request the update. The daemon keeps its current version.')),
			),
			Effect.match({
				onSuccess: (): Message => DaemonsSettingsSectionMessage.SucceededRequestHostUpdate({ hostId }),
				onFailure: (): Message => DaemonsSettingsSectionMessage.FailedRequestHostUpdate({ hostId }),
			}),
		),
)

// `useLaunchDaemon(...).launch`, after its guard: every output line as it happens.
const LaunchLocalDaemon = Command.make(
	'app/settings/LaunchLocalDaemon',
	{
		args: {
			syncMode: SyncForceMode,
			userId: Schema.NullOr(Schema.String),
			organizationId: Schema.NullOr(Schema.String),
			verifiedClaudePath: Schema.NullOr(Schema.String),
		},
		stream: true,
	},
	({ syncMode, userId, organizationId, verifiedClaudePath }) =>
		launchDaemon({
			options: {
				syncMode,
				tokenFactory: (hostId) => readApi().client.auth.daemon.token.create({ hostId }),
				userId,
				organizationId,
			},
			verifiedClaudePath,
		}).pipe(Stream.map((event) => DaemonsSettingsSectionMessage.AppliedLaunchDaemonEvent({ event }))),
)

// `autoFocus` on the alias field.
const FocusAliasInput = Mount.make('FocusHostAliasInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const DaemonsSettingsSectionModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	organizationId: Schema.NullOr(Schema.String),
	// `useUserInfo()`.
	infoUserId: Schema.NullOr(Schema.String),
	dbOrganizationId: Schema.NullOr(Schema.String),
	syncForceMode: SyncForceMode,
	hostStatsEnabled: Schema.Boolean,
	localDaemonEnabled: Schema.Boolean,
	hosts: opaque<HostsRead>(),
	// The clock the host rows read, as the render's `Date.now()` was: set with every host read and every heartbeat tick.
	nowMs: Schema.Number,
	// `undefined` until the query has reported.
	aliases: Schema.NullOr(opaque<HostAliasesResult>()),
	editingHostId: Schema.NullOr(Schema.String),
	editValue: Schema.String,
	generatedToken: Schema.NullOr(GeneratedToken),
	isCreatingToken: Schema.Boolean,
	launchModalOpen: Schema.Boolean,
	launchDaemon: opaque<LaunchDaemonState>(),
	verifiedClaudePath: Schema.NullOr(Schema.String),
	isTargetHostOnline: Schema.Boolean,
	deleteTarget: Schema.NullOr(DeleteTarget),
	// `requestHostUpdate.isPending` and its `variables.hostId`.
	requestingHostId: Schema.NullOr(Schema.String),
})

type Model = typeof DaemonsSettingsSectionModel.Type

const DaemonsSettingsSectionDef = Html.component({
	name: 'DaemonsSettingsSection',
	props: Schema.Struct({}),
	model: DaemonsSettingsSectionModel,
	message: DaemonsSettingsSectionMessage,
	restore: false,
})

// What the component computed in render from the providers and the launch hook.
const derive = (model: Model) => {
	const launchState = launchDaemonView(model.launchDaemon, model.isTargetHostOnline)
	const isRunning = isLaunchDaemonRunning(launchState)
	const launchUserId = model.userId ?? model.infoUserId
	const canLaunch = canLaunchDaemon({
		userId: launchUserId,
		organizationId: model.organizationId,
		localDaemonEnabled: model.localDaemonEnabled,
		isRunning,
	})
	return { launchState, isRunning, launchUserId, canLaunch }
}

const saveAlias = DaemonsSettingsSectionDef.update(($) => {
	const hostId = $.model.editingHostId
	if (hostId === null) {
		return $.model
	}
	const trimmed = $.model.editValue.trim()
	const closed = $.evolve({ editingHostId: null })
	return trimmed ? closed.run(RenameHost.make({ hostId, displayName: trimmed })) : closed
})

const cancelAlias = DaemonsSettingsSectionDef.update(($) => $.evolve({ editingHostId: null }))

const describeMachine = (machine: HostMachine | null, daemonVersion: string | null): string[] =>
	[
		machine?.os,
		machine?.cpuModel,
		machine ? `${machine.cpuCores} cores` : undefined,
		machine ? formatGbShort(machine.memTotalBytes) : undefined,
		daemonVersion ? `daemon ${daemonVersion}` : undefined,
		machine ? formatUptime(machine.uptimeSec) : undefined,
	].filter((fact): fact is string => Boolean(fact))

const hostRowClassName = (pressure: HostPressure | null): string => {
	if (!pressure) {
		return 'group flex flex-wrap items-center gap-3 bg-muted/50 rounded-md px-3 py-2'
	}
	const memoryAccent = pressure.memLevel === 'crit' ? 'border-l-[var(--terminal-error)]' : 'border-l-transparent'
	return `group flex flex-wrap items-start gap-3 bg-muted/50 px-4 py-3 border-l-2 ${memoryAccent}`
}

const loadStatBar = <Msg>(h: Html.H<Msg>, pressure: HostPressure) => {
	if (pressure.load1 === undefined || pressure.loadPct === undefined) {
		return null
	}
	const sub =
		pressure.load5 === undefined || pressure.load15 === undefined
			? undefined
			: `1m ${pressure.load1.toFixed(1)} · 5m ${pressure.load5.toFixed(1)} · 15m ${pressure.load15.toFixed(1)}`
	return HostStatBar(h, {
		label: 'load',
		value: pressure.load1.toFixed(1),
		pct: pressure.loadPct,
		level: pressure.loadLevel ?? 'ok',
		sub,
	})
}

const diskStatBar = <Msg>(h: Html.H<Msg>, pressure: HostPressure) => {
	if (pressure.diskUsedPct === undefined || pressure.diskFreeBytes === undefined) {
		return null
	}
	return HostStatBar(h, {
		label: 'disk',
		value: `${pressure.diskUsedPct}%`,
		pct: pressure.diskUsedPct,
		level: pressure.diskLevel ?? 'ok',
		sub: `${formatGbShort(pressure.diskFreeBytes)} free`,
	})
}

const hostStatBars = <Msg>(h: Html.H<Msg>, pressure: HostPressure, history: readonly HostStatsSample[]) => {
	const agentSessions =
		pressure.memDaemonTreeBytes === undefined
			? []
			: [
					' · ',
					h.span
						.class('text-[var(--terminal-accent)]')
						.children(`${formatGb(pressure.memDaemonTreeBytes)} in agent sessions`),
				]
	const trendCaption = history.length > 1 ? `last ${formatDuration(historySpanMs(history))}` : undefined
	return h.div.class('mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4').children(
		HostStatBar(h, {
			label: 'cpu',
			value: `${pressure.cpuPct}%`,
			pct: pressure.cpuPct,
			level: pressure.cpuLevel,
			spark: history.map((sample) => sample.cpuPct),
			sparkCriticalAt: 90,
			sub: trendCaption,
		}),
		HostStatBar(h, {
			label: 'mem',
			value: `${pressure.memPct}%`,
			pct: pressure.memPct,
			level: pressure.memLevel,
			selfPct: pressure.memDaemonTreePct,
			spark: history.map((sample) => sample.memPct),
			sparkCriticalAt: 85,
			sub: [`${formatGb(pressure.memUsedBytes)} / ${formatGb(pressure.memTotalBytes)}`, ...agentSessions],
		}),
		loadStatBar(h, pressure),
		diskStatBar(h, pressure),
	)
}

const hostClaudeUsage = <Msg>(h: Html.H<Msg>, limits: ClaudeUsageLimits) =>
	h.div
		.class('basis-full pl-5')
		.children(
			UsageLimitBars(h, { limits }),
			limits.available &&
				h.p
					.class('mt-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground')
					.children(
						`Claude${limits.subscription_type ? ` ${limits.subscription_type}` : ''} · checked ${formatDistanceToNowStrict(limits.checked_at, { addSuffix: true })}`,
					),
		)

// The daemons tab: the user's hosts with their pressure, usage and update controls, the launch token and the local daemon.
// `DaemonsSettingsSection(h, { props: {} })`. The launch and delete dialogs are top-layer popups drawn before the sections.
export const DaemonsSettingsSection = DaemonsSettingsSectionDef.make({
	init: () => {
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : null
		return {
			userId: auth?.user?.id ?? null,
			organizationId: auth?.organizationId ?? null,
			infoUserId: null,
			dbOrganizationId: null,
			...settingsOf(useSettingsStore.getState()),
			hosts: noLiveQueryRead<ContextOf<ReturnType<typeof hostsQuery>>>(),
			nowMs: Date.now(),
			aliases: null,
			editingHostId: null,
			editValue: '',
			generatedToken: null,
			isCreatingToken: false,
			launchModalOpen: false,
			launchDaemon: createInitialLaunchDaemonState(),
			verifiedClaudePath: null,
			isTargetHostOnline: true,
			deleteTarget: null,
			requestingHostId: null,
		}
	},
	update: {
		ChangedAuth: ($, { userId, organizationId }) => $.evolve({ userId, organizationId }),
		ChangedUserInfo: ($, { userId, dbOrganizationId }) => $.evolve({ infoUserId: userId, dbOrganizationId }),
		ChangedSettings: ($, { syncForceMode, hostStatsEnabled, localDaemonEnabled }) =>
			$.evolve({ syncForceMode, hostStatsEnabled, localDaemonEnabled }),
		ChangedHosts: ($, { read, nowMs }) => $.evolve({ hosts: read, nowMs }),
		Ticked: ($, { nowMs }) => $.evolve({ nowMs }),
		ChangedAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedVerifiedClaudePath: ($, { path }) => $.evolve({ verifiedClaudePath: path }),
		ChangedTargetHostOnline: ($, { isOnline }) => $.evolve({ isTargetHostOnline: isOnline }),
		ExpiredHostWait: ($) => $.evolve({ launchDaemon: expireHostWait }),
		// A new target host has no row yet, as the hook's query for a new identity had none.
		AppliedLaunchDaemonEvent: ($, { event }) =>
			$.evolve({
				launchDaemon: (state) => applyLaunchEvent(state, event),
				isTargetHostOnline: (isOnline) => (LaunchDaemonEvent.$is('Launched')(event) ? false : isOnline),
			}),
		ClickedEditAlias: ($, { hostId }) =>
			$.evolve({
				editValue: $.model.aliases?.data?.find((alias) => alias.hostId === hostId)?.displayName ?? '',
				editingHostId: hostId,
			}),
		UpdatedAliasValue: ($, { value }) => $.evolve({ editValue: value }),
		// Enter saves and Escape cancels.
		PressedAliasKey: ($, { key }) => (key === 'Enter' ? $.combine(saveAlias) : $.combine(cancelAlias)),
		ClickedSaveAlias: saveAlias,
		ClickedCancelAlias: cancelAlias,
		ClickedGenerateToken: ($) =>
			$.model.isCreatingToken ? $.model : $.evolve({ isCreatingToken: true }).run(CreateLaunchToken.make({})),
		SucceededCreateLaunchToken: ($, { token, expiresAt }) =>
			$.evolve({ isCreatingToken: false, generatedToken: { token, expiresAt } }),
		FailedCreateLaunchToken: ($) => $.evolve({ isCreatingToken: false }),
		ClickedCopyLaunchCommand: ($) => {
			const command = launchCommandOf($.model.generatedToken)
			return command ? $.run(CopyLaunchCommand.make({ command })) : $.model
		},
		ClickedLaunchDaemonEntryPoint: ($) => $.evolve({ launchModalOpen: true }),
		RequestedUpdateHost: ($, { hostId }) => {
			const { targetDaemonVersion } = useTargetDaemonVersion()
			if (!targetDaemonVersion) {
				return $.model
			}
			return $.evolve({ requestingHostId: hostId }).run(
				RequestHostUpdate.make({ hostId, version: targetDaemonVersion }),
			)
		},
		SucceededRequestHostUpdate: ($, { hostId }) =>
			$.evolve({ requestingHostId: (pending) => (pending === hostId ? null : pending) }),
		FailedRequestHostUpdate: ($, { hostId }) =>
			$.evolve({ requestingHostId: (pending) => (pending === hostId ? null : pending) }),
		ClickedDeleteHost: ($, { hostId, displayName }) => $.evolve({ deleteTarget: { hostId, displayName } }),
		RequestedCloseDeleteDialog: ($) => $.evolve({ deleteTarget: null }),
		ConfirmedDeleteHost: ($) => $.evolve({ deleteTarget: null }),
		RequestedOpenChangeLaunchModal: ($, { open }) =>
			open
				? $.evolve({ launchModalOpen: true })
				: $.evolve({ launchModalOpen: false, launchDaemon: createInitialLaunchDaemonState() }),
		RequestedResetLaunchDaemon: ($) => $.evolve({ launchDaemon: createInitialLaunchDaemonState() }),
		RequestedLaunchDaemon: ($) => {
			const { model } = $
			const { canLaunch, launchUserId } = derive(model)
			if (!canLaunch) {
				return model
			}
			return $.evolve({ launchDaemon: beginLaunch(model.launchDaemon) }).run(
				LaunchLocalDaemon.make({
					syncMode: model.syncForceMode,
					userId: launchUserId,
					organizationId: model.organizationId,
					verifiedClaudePath: model.verifiedClaudePath,
				}),
			)
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({
					userId: auth.user?.id ?? null,
					organizationId: auth.organizationId ?? null,
				})),
				Stream.changesWith(
					(left, right) => left.userId === right.userId && left.organizationId === right.organizationId,
				),
				Stream.map((auth) => DaemonsSettingsSectionMessage.ChangedAuth(auth)),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(
				Stream.map((info) => ({
					userId: info.userId ?? null,
					dbOrganizationId: info.dbOrganizationId ?? null,
				})),
				Stream.changesWith(
					(left, right) => left.userId === right.userId && left.dbOrganizationId === right.dbOrganizationId,
				),
				Stream.map((info) => DaemonsSettingsSectionMessage.ChangedUserInfo(info)),
			),
		),
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, settingsOf).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => DaemonsSettingsSectionMessage.ChangedSettings(settings)),
			),
		),
		Subscription.make('hosts', [model.userId], ([userId]) =>
			syncLiveQueryStream((q, sync) => (userId === null ? undefined : hostsQuery(q, sync, userId))).pipe(
				Stream.mapEffect((read) =>
					Clock.currentTimeMillis.pipe(
						Effect.map((nowMs) => DaemonsSettingsSectionMessage.ChangedHosts({ read, nowMs })),
					),
				),
			),
		),
		Subscription.make(
			'host-stats-clock',
			hostStatsClockStream().pipe(Stream.map((nowMs) => DaemonsSettingsSectionMessage.Ticked({ nowMs }))),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((aliases) => DaemonsSettingsSectionMessage.ChangedAliases({ aliases })),
			),
		),
		Subscription.make(
			'verified-claude-path',
			verifiedClaudePathStream().pipe(
				Stream.map((path) => DaemonsSettingsSectionMessage.ChangedVerifiedClaudePath({ path })),
			),
		),
		Subscription.make(
			'target-host-online',
			[model.launchDaemon.targetHostId, model.dbOrganizationId, derive(model).launchUserId],
			([targetHostId, dbOrganizationId, userId]) =>
				isHostOnlineStream(
					hostOnlineIdentity({ targetHostId, dbOrganizationId: dbOrganizationId ?? undefined, userId }),
				).pipe(
					Stream.map((online) =>
						DaemonsSettingsSectionMessage.ChangedTargetHostOnline({ isOnline: online.isOnline }),
					),
				),
		),
		model.launchDaemon.status === 'waiting-for-host' &&
			Subscription.make('host-wait', [model.launchDaemon.targetHostId], () =>
				hostWaitExpiryStream().pipe(Stream.map(() => DaemonsSettingsSectionMessage.ExpiredHostWait())),
			),
	],
	view: (h, model) => {
		const statusNow = model.nowMs
		const hosts = model.hosts.data
		const aliases = model.aliases?.data
		const { launchState, isRunning, canLaunch } = derive(model)
		// These two only read the build config; they call no React hook.
		const cliStage = useDaemonCliStage()
		const { targetDaemonVersion } = useTargetDaemonVersion()

		const installCommand = targetDaemonVersion
			? `npm install -g @humanlayer/cli@${targetDaemonVersion}`
			: getHumanLayerCliInstallCommand(cliStage)

		const launchCommand = launchCommandOf(model.generatedToken)
		const hasOperationalHost =
			hosts?.some((host) => host.status === 'online' && !isAttachedSessionsOnly(host)) ?? false

		const aliasEditor = h.div.class('flex items-center gap-1 flex-1').children(
			Input(h, { class: 'h-7 text-sm' })
				.key('alias-input')
				.value(model.editValue)
				.attr('placeholder', 'Host name')
				.on('input', ({ value }) => DaemonsSettingsSectionMessage.UpdatedAliasValue({ value }))
				.on('keydown', ({ key }) =>
					key === 'Enter' || key === 'Escape'
						? DaemonsSettingsSectionMessage.PressedAliasKey({ key })
						: undefined,
				)
				.onMount(FocusAliasInput()),
			Button(h, { variant: 'ghost', size: 'icon', class: 'h-7 w-7 shrink-0' })
				.attr('aria-label', 'Save alias')
				.on('click', DaemonsSettingsSectionMessage.ClickedSaveAlias())
				.children(Icon(h, 'Check', Check, { class: 'h-3 w-3' })),
			Button(h, { variant: 'ghost', size: 'icon', class: 'h-7 w-7 shrink-0' })
				.attr('aria-label', 'Cancel editing')
				.on('click', DaemonsSettingsSectionMessage.ClickedCancelAlias())
				.children(Icon(h, 'X', X, { class: 'h-3 w-3' })),
		)

		const hostRow = (host: Host) => {
			const alias = aliases?.find((a) => a.hostId === host.host_id)
			const shortId = host.host_id?.substring(0, 8) ?? 'unknown'
			const isEditing = model.editingHostId === host.host_id
			const displayName =
				alias?.displayName ??
				(host.host_name && mirroredAgentLabel(host)
					? `${host.host_name} · ${mirroredAgentLabel(host)}`
					: (host.host_name ?? shortId))
			const status = getHostStatus(host, statusNow)
			const updateStalled = isUpdateStalled(host, statusNow)
			const updateState = updateStalled ? 'failed' : getHostUpdateState(host, targetDaemonVersion)
			const updatable = isHostUpdatable(host)
			const oldSelfUpdater = hasOldSelfUpdater(host)
			const stalledUpdateError = oldSelfUpdater ? OLD_UPDATER_STALLED_UPDATE_ERROR : STALLED_UPDATE_ERROR
			const daemonVersion = host.daemon_version && host.daemon_version !== 'dev' ? host.daemon_version : null
			const statusPresentation = STATUS_PRESENTATION[status]

			const pressure =
				status === 'online' && model.hostStatsEnabled
					? getHostPressure(host.stats, host.machine, statusNow)
					: null
			const usageLimits = host.coding_agent_usage_limits?.claude ?? null
			const rowKey = getOnlineHostKey(host)
			const updateControl = HostUpdateControl(h, {
				key: rowKey,
				props: {
					updateState,
					updatable,
					targetDaemonVersion,
					updateError: updateStalled ? stalledUpdateError : host.update_error,
					installCommand,
					isRequesting: model.requestingHostId === host.host_id,
					activeSessionCount: host.stats?.sessionCount ?? 0,
					oldSelfUpdater,
				},
				onEmit: {
					RequestedUpdate: () => DaemonsSettingsSectionMessage.RequestedUpdateHost({ hostId: host.host_id }),
				},
			})

			const hostStatsRow = (activePressure: HostPressure) => {
				// The history is module state keyed by host, recorded as the row renders; it calls no React hook.
				const history = useHostStatsHistory(host.host_id, host.stats)
				const machineFacts = describeMachine(host.machine, daemonVersion)
				return h.div.class('min-w-0 flex-1').children(
					h.div.class('flex items-center gap-2').children(
						h.span
							.class(`font-mono text-[10px] uppercase tracking-wider ${statusPresentation.textClass}`)
							.children(statusPresentation.label),
						h.span.class('text-sm font-medium').children(alias?.displayName ?? host.host_name ?? shortId),
						h.span.class('font-mono text-xs text-muted-foreground').children(shortId),
						Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 hover:opacity-100',
						})
							.attr('aria-label', 'Edit alias')
							.on('click', DaemonsSettingsSectionMessage.ClickedEditAlias({ hostId: host.host_id }))
							.children(Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3' })),
						h.div.class('ml-auto').children(updateControl),
					),
					machineFacts.length > 0 &&
						h.div
							.class('mt-1 font-mono text-[11px] text-muted-foreground')
							.children(machineFacts.join(' · ')),
					hostStatBars(h, activePressure, history),
					HostActiveSessionsWired(h, {
						key: rowKey,
						props: {
							sessionCount: activePressure.sessionCount,
							activeSessionIds: activePressure.activeSessionIds,
						},
					}),
					HostTopProcesses(h, {
						key: rowKey,
						props: { groups: activePressure.topProcesses, memTotalBytes: activePressure.memTotalBytes },
					}),
				)
			}

			const plainRow = [
				h.div
					.class('flex-1 min-w-0')
					.children(
						h.span.class('text-sm font-medium').children(displayName),
						h.span.class('text-xs text-muted-foreground ml-2').children(`(${shortId})`),
						isAttachedSessionsOnly(host) &&
							h.span
								.class('text-xs text-muted-foreground ml-2')
								.children(`${mirroredAgentLabel(host) ?? 'Mirrored'} sessions only`),
						daemonVersion && h.span.class('text-xs text-muted-foreground ml-2').children(daemonVersion),
					),
				h.span.class(`text-xs font-medium ${statusPresentation.textClass}`).children(statusPresentation.label),
				updateControl,
				Button(h, {
					variant: 'ghost',
					size: 'icon',
					class: 'h-7 w-7 shrink-0 opacity-0 group-hover:opacity-100 hover:opacity-100',
				})
					.attr('aria-label', 'Edit alias')
					.on('click', DaemonsSettingsSectionMessage.ClickedEditAlias({ hostId: host.host_id }))
					.children(Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3' })),
			]

			const body = () => {
				if (isEditing) {
					return aliasEditor
				}
				return pressure ? hostStatsRow(pressure) : plainRow
			}

			return h.div
				.key(rowKey)
				.class(hostRowClassName(pressure))
				.children(
					h.div.class(
						`h-2 w-2 rounded-full shrink-0 ${pressure ? 'mt-1.5' : ''} ${statusPresentation.dotClass}`,
					),
					body(),
					canDeleteHost(host, statusNow) &&
						Button(h, { variant: 'destructive', size: 'sm' })
							.attr('aria-label', 'Delete host')
							.on(
								'click',
								DaemonsSettingsSectionMessage.ClickedDeleteHost({ hostId: host.host_id, displayName }),
							)
							.children(Icon(h, 'Trash2', Trash2, { class: 'size-3.5' })),
					usageLimits && hostClaudeUsage(h, usageLimits),
				)
		}

		const { deleteTarget } = model

		return h.div.class('space-y-6').children(
			// Top-layer popups: drawn first so they are never the last child of the spaced column.
			LaunchDaemonModal(h, {
				props: { open: model.launchModalOpen, state: launchState, canLaunch, isRunning },
				onEmit: {
					ChangedOpen: ({ open }) => DaemonsSettingsSectionMessage.RequestedOpenChangeLaunchModal({ open }),
					Launched: () => DaemonsSettingsSectionMessage.RequestedLaunchDaemon(),
					Reset: () => DaemonsSettingsSectionMessage.RequestedResetLaunchDaemon(),
				},
			}),
			deleteTarget &&
				HostDeleteDialog(h, {
					key: deleteTarget.hostId,
					props: {
						open: true,
						displayName: deleteTarget.displayName,
						// The dialog guards its own confirm while it runs, which is what `deleteHost.isPending` covered.
						isPending: false,
						onConfirm: () =>
							Effect.runPromise(
								deleteHost({ hostId: deleteTarget.hostId }).pipe(
									Effect.tapError((error) =>
										Effect.sync(() =>
											toast.error('Could not delete host', {
												description: getDeleteHostErrorDescription(error),
											}),
										),
									),
									Effect.tap(() => Effect.sync(() => toast.success('Host deleted'))),
									Effect.asVoid,
								),
							),
					},
					onEmit: {
						RequestedClose: () => DaemonsSettingsSectionMessage.RequestedCloseDeleteDialog(),
						Confirmed: () => DaemonsSettingsSectionMessage.ConfirmedDeleteHost(),
					},
				}),

			// Daemon Hosts
			h.section.children(
				h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children('Daemon Hosts'),
				!hosts?.length
					? h.div
							.class('flex items-center gap-2')
							.children(
								h.p.class('text-sm text-muted-foreground').children('No daemon hosts.'),
								model.localDaemonEnabled &&
									LaunchDaemonEntryPoint(h).on(
										'click',
										DaemonsSettingsSectionMessage.ClickedLaunchDaemonEntryPoint(),
									),
							)
					: h.div
							.class('space-y-2')
							.children(
								!hasOperationalHost &&
									h.p
										.class('text-sm text-muted-foreground')
										.children('No host can start or continue work.'),
								hosts.map(hostRow),
							),
			),

			// Launch Token
			h.section.children(
				h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children('Launch Token'),
				h.p
					.class('text-sm text-muted-foreground mb-4')
					.children(
						'Generate a token to register daemons in non-interactive environments (CI, SSH, containers). Tokens expire after 24 hours.',
					),
				Button(h, { variant: 'outline', size: 'sm' })
					.on('click', DaemonsSettingsSectionMessage.ClickedGenerateToken())
					.disabled(model.isCreatingToken)
					.children(model.isCreatingToken ? 'Generating...' : 'Generate Launch Token'),
			),

			model.generatedToken &&
				h.section.children(
					h.h3
						.class('text-sm font-semibold mb-2 text-muted-foreground')
						.children(Icon(h, 'Terminal', Terminal, { class: 'h-3.5 w-3.5 inline-block mr-1' }), 'Usage'),
					h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs break-all relative group').children(
						launchCommand,
						Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'absolute top-2 right-2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity',
						})
							.attr('aria-label', 'Copy launch command')
							.on('click', DaemonsSettingsSectionMessage.ClickedCopyLaunchCommand())
							.children(Icon(h, 'Copy', Copy, { class: 'h-3 w-3' })),
					),
					h.p
						.class('text-xs text-muted-foreground mt-1')
						.children(`Expires: ${new Date(model.generatedToken.expiresAt).toLocaleString()}`),
				),

			isDesktop() &&
				h.section.children(
					h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children('Advanced'),
					LocalDaemonSetting(h, { props: {} }),
				),
		)
	},
})
