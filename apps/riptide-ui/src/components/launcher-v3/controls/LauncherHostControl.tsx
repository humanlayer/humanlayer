import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { formatUsagePercent, formatUsageReset } from '@/components/usage-limits/format-usage-reset'
import { type HostState, describeHostState } from '@/lib/host-state'
import { formatGbShort, formatRunningSessions, type HostPressure } from '@/lib/host-stats'

import { LauncherHostControl as LauncherHostControlUi, LauncherHostControlEvents } from './LauncherHostControl.ui'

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

export interface LauncherHostControlProps {
	state: LauncherHostControlState
	selectedHostId: string | null
	isDesktopApp: boolean
	disabled?: boolean
	onSelectHost: (hostId: string) => void
	onOpenDaemonSettings: () => void
	onLaunchDesktopApp: () => void
	onDownloadDesktopApp: () => void
	onBlur: () => void
}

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

export function LauncherHostControl({
	state,
	selectedHostId,
	isDesktopApp,
	disabled = false,
	onSelectHost,
	onOpenDaemonSettings,
	onLaunchDesktopApp,
	onDownloadDesktopApp,
	onBlur,
}: LauncherHostControlProps) {
	return (
		<Island
			component={LauncherHostControlUi}
			props={{ state, selectedHostId, isDesktopApp, disabled }}
			onEmit={(event) =>
				LauncherHostControlEvents.match(event, {
					Picked: (e) => onSelectHost(e.hostId),
					RequestedOpenDaemonSettings: () => onOpenDaemonSettings(),
					RequestedLaunchDesktopApp: () => onLaunchDesktopApp(),
					RequestedDownloadDesktopApp: () => onDownloadDesktopApp(),
					Blurred: () => onBlur(),
				})
			}
		/>
	)
}
