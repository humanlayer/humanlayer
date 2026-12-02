import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { ChevronDown, Cloud, CloudOff, Gauge, Laptop, LoaderCircle, Plus } from 'lucide'

import { HostMeter } from '@/components/host-stats/HostStatsMeters.ui'
import { formatUsagePercent, formatUsageReset } from '@/components/usage-limits/format-usage-reset'
import { severityTextClass } from '@/components/usage-limits/usage-limit-presentation'
import { describeHostState, type HostState } from '@/lib/host-state'
import { formatGbShort, formatRunningSessions, type HostPressure } from '@/lib/host-stats'

export interface LauncherHostOption {
	id: string
	label: string
	isLocal: boolean
	usageLimits?: ClaudeUsageLimits | null
	state?: HostState
	registered?: boolean
	recommended?: boolean
	pressure?: HostPressure | null
}

export type LauncherHostControlState =
	| { status: 'loading' }
	| { status: 'empty' }
	| { status: 'available'; hosts: readonly LauncherHostOption[] }

/** The one window worth mentioning for a host, short enough to sit on a menu sub-line. */
export function usageHeadline(limits: ClaudeUsageLimits | null | undefined): string | null {
	const worst = mostConstrainedUsageWindow(limits)
	if (!worst) return null
	const reset = formatUsageReset(worst.window.resets_at)
	const label = usageWindowLabel(worst.id)
	if (worst.severity === 'rejected') return reset ? `${label} limit, resets ${reset}` : `${label} limit reached`
	return `${formatUsagePercent(worst.window.used_percent)} of ${label} limit`
}

export function hostStateBadge(host: LauncherHostOption): string | null {
	return describeHostState({
		state: host.state ?? 'online',
		hostLabel: host.label,
		isLocal: host.isLocal,
		acceptsLaunch: true,
	}).badge
}

export function describeTrigger(
	status: LauncherHostControlState['status'],
	selectedHost: LauncherHostOption | undefined,
	headline: string | null,
): string {
	if (status === 'loading') return 'Loading hosts'
	if (status === 'empty') return 'No host online'
	if (!selectedHost) return 'Select host'
	return [selectedHost.label, hostStateBadge(selectedHost), headline].filter(Boolean).join(' · ')
}

export function hostLoadSummary(pressure: HostPressure): string {
	const memory = `${formatGbShort(pressure.memFreeBytes)} free of ${formatGbShort(pressure.memTotalBytes)}`
	const load =
		pressure.load1 !== undefined && pressure.cpuCores !== undefined
			? ` · load ${pressure.load1.toFixed(1)} / ${pressure.cpuCores} cores`
			: ''
	return `${formatRunningSessions(pressure.sessionCount)} · ${memory}${load}`
}

const TRIGGER_STATUS_CLASS =
	'h-7 min-w-0 max-w-full gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent'
const TRIGGER_EMPTY_CLASS =
	'h-7 min-w-0 max-w-full gap-1.5 px-2 text-xs text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive data-[state=open]:border-destructive data-[state=open]:bg-destructive/10 data-[state=open]:text-destructive'
const TRIGGER_LABEL_CLASS = 'group-data-[density=compact]/tray:hidden group-data-[density=minimal]/tray:hidden'

// The menu's non-host items share the kit's value space with the host ids, so the actions carry a prefix no host id has.
const OPEN_DAEMON_SETTINGS = 'action:open-daemon-settings'
const LAUNCH_DESKTOP_APP = 'action:launch-desktop-app'
const DOWNLOAD_DESKTOP_APP = 'action:download-desktop-app'

export const LauncherHostControlProps = Schema.Struct({
	state: opaque<LauncherHostControlState>(),
	selectedHostId: Schema.NullOr(Schema.String),
	isDesktopApp: Schema.Boolean,
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherHostControlMessage = UiSchema.TaggedEnum({
	PickedHostMenuItem: { value: Schema.String },
	BlurredTrigger: {},
})

export const LauncherHostControlEvents = UiSchema.TaggedEnum({
	Picked: { hostId: Schema.String },
	RequestedOpenDaemonSettings: {},
	RequestedLaunchDesktopApp: {},
	RequestedDownloadDesktopApp: {},
	Blurred: {},
})

const HostMeters = <Msg>(
	h: Html.H<Msg>,
	input: { readonly pressure: HostPressure; readonly showLabels?: boolean; readonly class?: string },
) => {
	const showLabels = input.showLabels ?? true
	const barClass = showLabels ? undefined : '[&>span:nth-child(1)]:w-6'
	return h.span
		.class(cn(showLabels ? 'flex shrink-0 items-center gap-3' : 'flex shrink-0 items-center gap-2', input.class))
		.children(
			HostMeter(h, {
				label: 'cpu',
				pct: input.pressure.cpuPct,
				level: input.pressure.cpuLevel,
				showLabel: showLabels,
				class: barClass,
			}),
			HostMeter(h, {
				label: 'mem',
				pct: input.pressure.memPct,
				level: input.pressure.memLevel,
				showLabel: showLabels,
				class: barClass,
			}),
		)
}

const HostIcon = <Msg>(h: Html.H<Msg>, input: { readonly isLocal: boolean }) =>
	input.isLocal
		? Icon(h, 'Laptop', Laptop, { class: 'size-3.5 shrink-0 text-[var(--terminal-accent)]' })
		: Icon(h, 'Cloud', Cloud, { class: 'size-3.5 shrink-0 text-[var(--terminal-warning)]' })

const HostStateBadge = <Msg>(h: Html.H<Msg>, input: { readonly host: LauncherHostOption }) => {
	const badge = hostStateBadge(input.host)
	if (!badge) {
		return undefined
	}
	return h.span
		.attrs({ 'data-host-state': input.host.state })
		.class('shrink-0 text-[10px] text-[var(--terminal-warning)]')
		.children(badge)
}

const HostSubline = <Msg>(h: Html.H<Msg>, input: { readonly host: LauncherHostOption }) => {
	const { host } = input
	if (host.registered === false) {
		return undefined
	}
	const worst = mostConstrainedUsageWindow(host.usageLimits)
	const location = host.isLocal ? 'This device' : 'Remote'
	const online = (host.state ?? 'online') === 'online' ? `${location} · online` : location
	const summary = host.pressure ? hostLoadSummary(host.pressure) : online
	if (!worst) {
		return h.span.class('truncate text-[10px] text-muted-foreground').children(summary)
	}
	return h.span
		.class('truncate text-[10px] text-muted-foreground')
		.children(
			`${summary} · `,
			h.span.class(severityTextClass[worst.severity]).children(usageHeadline(host.usageLimits) ?? ''),
		)
}

const TriggerContent = <Msg>(h: Html.H<Msg>, input: { readonly selectedHost: LauncherHostOption | undefined }) => {
	const { selectedHost } = input
	const worst = mostConstrainedUsageWindow(selectedHost?.usageLimits)
	return [
		selectedHost
			? HostIcon(h, { isLocal: selectedHost.isLocal })
			: Icon(h, 'Cloud', Cloud, { class: 'size-3.5 shrink-0' }),
		h.span.class(`truncate ${TRIGGER_LABEL_CLASS}`).children(selectedHost?.label ?? 'Select host'),
		selectedHost?.pressure &&
			HostMeters(h, { pressure: selectedHost.pressure, showLabels: false, class: TRIGGER_LABEL_CLASS }),
		worst && Icon(h, 'Gauge', Gauge, { class: `size-3.5 shrink-0 ${severityTextClass[worst.severity]}` }),
	]
}

const TriggerInner = <Msg>(
	h: Html.H<Msg>,
	input: { readonly state: LauncherHostControlState; readonly selectedHost: LauncherHostOption | undefined },
) => {
	const { state, selectedHost } = input
	if (state.status === 'loading') {
		return [
			Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3.5 shrink-0 animate-spin' }),
			h.span.attrs({ role: 'status' }).class(TRIGGER_LABEL_CLASS).children('Loading hosts'),
		]
	}
	if (state.status === 'empty') {
		return [
			Icon(h, 'CloudOff', CloudOff, { class: 'size-3.5 shrink-0 text-destructive' }),
			h.span.attrs({ role: 'status' }).class(TRIGGER_LABEL_CLASS).children('No host online'),
		]
	}
	return TriggerContent(h, { selectedHost })
}

// Draw it as `LauncherHostControl(h, { props: { state, selectedHostId, isDesktopApp, disabled? }, onEmit: { Picked: ({ hostId }) => msg, RequestedOpenDaemonSettings: ..., RequestedLaunchDesktopApp: ..., RequestedDownloadDesktopApp: ..., Blurred: ... } })`.
export const LauncherHostControl = Html.component({
	name: 'LauncherHostControl',
	props: LauncherHostControlProps,
	model: Schema.Struct({}),
	message: LauncherHostControlMessage,
	events: LauncherHostControlEvents,
}).make({
	init: () => ({}),
	update: {
		PickedHostMenuItem: ($, { value }) => {
			const { state } = $.props
			if (state.status === 'available' && state.hosts.some((host) => host.id === value)) {
				return $.emit(LauncherHostControlEvents.Picked({ hostId: value }))
			}
			if (value === OPEN_DAEMON_SETTINGS) {
				return $.emit(LauncherHostControlEvents.RequestedOpenDaemonSettings())
			}
			if (value === LAUNCH_DESKTOP_APP) {
				return $.emit(LauncherHostControlEvents.RequestedLaunchDesktopApp())
			}
			if (value === DOWNLOAD_DESKTOP_APP) {
				return $.emit(LauncherHostControlEvents.RequestedDownloadDesktopApp())
			}
			return $.model
		},
		BlurredTrigger: ($) => $.emit(LauncherHostControlEvents.Blurred()),
	},
	view: (h) => {
		const { state, selectedHostId, isDesktopApp } = h.props
		const disabled = h.props.disabled ?? false
		const hosts = state.status === 'available' ? state.hosts : []
		const selectedHost = hosts.find(({ id }) => id === selectedHostId)
		const triggerTitle = describeTrigger(state.status, selectedHost, usageHeadline(selectedHost?.usageLimits))
		const hasReportedStats = hosts.some((host) => host.pressure)
		const checkedHostId = selectedHost?.id ?? ''
		const hostItems = hosts.map((host) => ({
			value: host.id,
			label: host.label,
			checked: host.id === checkedHostId,
		}))
		const desktopItems = isDesktopApp
			? []
			: [
					{ value: LAUNCH_DESKTOP_APP, label: 'Launch desktop app' },
					{ value: DOWNLOAD_DESKTOP_APP, label: 'Download desktop app' },
				]

		return DropdownMenu(h, {
			props: {
				items: [
					...hostItems,
					{ value: OPEN_DAEMON_SETTINGS, label: 'Run on a remote worker...' },
					...desktopItems,
				],
				align: 'start',
				// Radix slides a popup that overflows along the trigger's edge; the kit would flip its alignment.
				collisionAvoidance: { align: 'shift', fallbackAxisSide: 'none' },
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => LauncherHostControlMessage.PickedHostMenuItem({ value }),
			},
			// A view draws one node, and Radix's trigger and portalled content are two: this `contents` wrapper is the kit's forced one.
			view: (menu) =>
				h.div.class('contents').children(
					DropdownMenuContent(h, menu, {
						ariaLabel: 'Host selection',
						class: hasReportedStats ? 'w-[600px]' : 'w-80',
						children: [
							DropdownMenuLabel(h, {
								class: 'font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground',
							}).children('Run on'),
							state.status === 'loading' &&
								h.div
									.attrs({ role: 'status' })
									.class('flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground')
									.children(
										Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3.5 animate-spin' }),
										'Loading available hosts',
									),
							state.status === 'empty' &&
								h.div
									.attrs({ role: 'status' })
									.class('px-2 py-1.5 text-xs text-muted-foreground')
									.children('No host online. A host must be online to start.'),
							state.status === 'available' &&
								DropdownMenuRadioGroup(h, menu).children(
									hosts.map((host) =>
										DropdownMenuRadioItem(h, menu, {
											value: host.id,
											checked: host.id === checkedHostId,
											class: host.state === 'offline' ? 'items-start opacity-50' : 'items-start',
											children: [
												HostIcon(h, { isLocal: host.isLocal }),
												h.span
													.class('flex min-w-0 flex-1 flex-col')
													.children(
														h.span
															.class('flex items-center gap-2')
															.children(
																h.span
																	.class('truncate text-xs font-medium')
																	.children(host.label),
																HostStateBadge(h, { host }),
																h.span
																	.class(
																		'font-mono text-[10px] text-muted-foreground',
																	)
																	.children(host.id.substring(0, 6)),
																host.recommended &&
																	h.span
																		.class(
																			'border border-[var(--terminal-success)]/30 bg-[var(--terminal-success)]/10 px-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--terminal-success)]',
																		)
																		.children('Most headroom'),
															),
														HostSubline(h, { host }),
													),
												host.pressure && HostMeters(h, { pressure: host.pressure }),
											],
										}).key(host.id),
									),
								),
							DropdownMenuSeparator(h, menu),
							DropdownMenuItem(h, menu, {
								value: OPEN_DAEMON_SETTINGS,
								children: [
									Icon(h, 'Plus', Plus, { class: 'size-3.5 text-[var(--terminal-accent)]' }),
									h.span
										.class('flex min-w-0 flex-col')
										.children(
											h.span.class('text-xs font-medium').children('Run on a remote worker...'),
											h.span
												.class('text-[10px] text-muted-foreground')
												.children('Open host settings'),
										),
								],
							}).key('open-daemon-settings'),
							!isDesktopApp &&
								DropdownMenuItem(h, menu, {
									value: LAUNCH_DESKTOP_APP,
									children: [
										Icon(h, 'Laptop', Laptop, { class: 'size-3.5 text-[var(--terminal-accent)]' }),
										h.span
											.class('flex min-w-0 flex-col')
											.children(
												h.span.class('text-xs font-medium').children('Launch desktop app'),
												h.span
													.class('text-[10px] text-muted-foreground')
													.children('Open this page in the desktop app'),
											),
									],
								}).key('launch-desktop-app'),
							!isDesktopApp &&
								DropdownMenuItem(h, menu, {
									value: DOWNLOAD_DESKTOP_APP,
									children: [
										h.span
											.class('flex min-w-0 flex-col')
											.children(
												h.span.class('text-xs font-medium').children('Download desktop app'),
												h.span
													.class('text-[10px] text-muted-foreground')
													.children('Get the HumanLayer desktop app'),
											),
									],
								}).key('download-desktop-app'),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: state.status === 'empty' ? TRIGGER_EMPTY_CLASS : TRIGGER_STATUS_CLASS,
						})
							.disabled(disabled)
							.attrs({
								'aria-label': 'Host',
								'aria-busy': String(state.status === 'loading'),
								title: triggerTitle,
							})
							.on('blur', LauncherHostControlMessage.BlurredTrigger()),
						{ disabled },
					).children(
						TriggerInner(h, { state, selectedHost }),
						Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5 shrink-0 opacity-50' }),
					),
				),
		})
	},
})
