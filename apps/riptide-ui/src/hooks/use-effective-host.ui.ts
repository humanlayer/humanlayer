import type { OnlineHost } from '@humanlayer/db/tables/online-hosts'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'
import { hostStatsClockStream } from '@/lib/host-stats.ui'
import { getHostStatus } from '@/lib/host-status'

import { isLocalDaemonStarting, useLocalDaemonLaunchStore } from './stores/localDaemonLaunchStore'
import { useNewTaskFormStore } from './stores/newTaskFormStore'
import { useSettingsStore } from './stores/settingsStore'
import { localHostIdStateStream } from './use-colocated.ui'

export interface EffectiveHost {
	host_id: string
	organization_id: string
	user_id: string
	host_name: string | null
}

export interface UseEffectiveHostResult {
	/** True once the current user's host query has resolved and, on desktop, this device's host id is known. */
	isReady: boolean
	/** Online hosts for the current user, ordered alphabetically by name. */
	availableHosts: EffectiveHost[]
	/** True when at least one host is online. */
	hasHosts: boolean
	/**
	 * The host the form should act against: the user's explicit selection if it is
	 * online, otherwise the last-used host if online, otherwise the most recent host.
	 * Empty string when no hosts are available.
	 */
	hostId: string
	preferredHostId: string
	/** True when the effective host is the same machine running the Tauri app. */
	isColocated: boolean
	/** The local Tauri host id, or null in the browser / before resolution. */
	localHostId: string | null
	/** True when a host is selected and it is not the local machine. */
	isRemoteHost: boolean
}

export interface PreferredHostInput {
	hosts: ReadonlyArray<
		Pick<OnlineHost, 'host_id' | 'status' | 'last_seen'> & Partial<Pick<OnlineHost, 'capabilities'>>
	>
	userSelectedHostId: string | null
	lastUsedHostId: string | null
	localHostId: string | null
	localDaemonStarting: boolean
	/** The saved local daemon setting; defaults to on. */
	localDaemonEnabled?: boolean
	nowMs: number
}

export function pickPreferredHostId({
	hosts,
	userSelectedHostId,
	lastUsedHostId,
	localHostId,
	localDaemonStarting,
	localDaemonEnabled = true,
	nowMs,
}: PreferredHostInput): string {
	const launchableHosts = hosts.filter((host) => !isAttachedSessionsOnly({ capabilities: host.capabilities ?? null }))
	const onlineHosts = launchableHosts.filter((host) => getHostStatus(host, nowMs) === 'online')
	const isKnown = (hostId: string | null): hostId is string =>
		hostId !== null && launchableHosts.some((host) => host.host_id === hostId)
	// With the local daemon turned off, an offline local host is a poor default while another host is online.
	// An explicit selection still wins, so an open draft is never retargeted.
	const passOverLocalHost =
		!localDaemonEnabled &&
		localHostId !== null &&
		!onlineHosts.some((host) => host.host_id === localHostId) &&
		onlineHosts.length > 0
	if (isKnown(userSelectedHostId)) return userSelectedHostId
	if (isKnown(lastUsedHostId) && !(passOverLocalHost && lastUsedHostId === localHostId)) return lastUsedHostId
	const localHostHasNoRow = !hosts.some((host) => host.host_id === localHostId)
	if (localHostId && !passOverLocalHost && (isKnown(localHostId) || (localDaemonStarting && localHostHasNoRow))) {
		return localHostId
	}
	return onlineHosts[0]?.host_id ?? ''
}

export function pickOnlineHostId(
	onlineHosts: readonly EffectiveHost[],
	userSelectedHostId: string | null,
	lastUsedHostId: string | null,
): string {
	const isOnline = (hostId: string | null): hostId is string =>
		hostId !== null && onlineHosts.some((host) => host.host_id === hostId)
	if (isOnline(userSelectedHostId)) return userSelectedHostId
	if (isOnline(lastUsedHostId)) return lastUsedHostId
	return onlineHosts[0]?.host_id ?? ''
}

const LAST_USED_HOST_KEY = 'riptide:lastUsedHostId'

// `useLocalStorage<string | null>` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event.
// An unreadable value is the hook's initial value, null.
const lastUsedHostIdOf = (raw: string | null): string | null => {
	if (raw === null) {
		return null
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return typeof parsed === 'string' ? parsed : null
	} catch {
		return null
	}
}

const lastUsedHostIdStream = (): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => window.localStorage.getItem(LAST_USED_HOST_KEY),
	}).pipe(Stream.map(lastUsedHostIdOf), Stream.changes)

const userIdStream = (): Stream.Stream<string | null> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
	)

const hostRowsStream = () =>
	userIdStream().pipe(
		Stream.switchMap((userId) =>
			syncLiveQueryStream((q, sync) => {
				if (!userId) {
					return undefined
				}
				return q
					.from({ hosts: sync.onlineHostsCollection })
					.where(({ hosts }) => eq(hosts.user_id, userId))
					.select(({ hosts }) => ({
						host_id: hosts.host_id,
						organization_id: hosts.organization_id,
						user_id: hosts.user_id,
						host_name: hosts.host_name,
						capabilities: hosts.capabilities,
						status: hosts.status,
						last_seen: hosts.last_seen,
					}))
					.orderBy(({ hosts }) => hosts.host_name, 'asc')
			}),
		),
	)

// `useEffectiveHost()` as a Stream of its result (schema: `opaque<UseEffectiveHostResult>()`). Declare it with no deps:
//   Subscription.make('effectiveHost', effectiveHostStream().pipe(Stream.map(toMessage)))
export const effectiveHostStream = (): Stream.Stream<UseEffectiveHostResult> =>
	Stream.zipLatestAll(
		lastUsedHostIdStream(),
		zustandStream(useNewTaskFormStore, (state) => state.userSelectedHostId),
		zustandStream(useLocalDaemonLaunchStore, (state) => isLocalDaemonStarting(state.phase)),
		zustandStream(useSettingsStore, (state) => state.localDaemonEnabled),
		localHostIdStateStream(),
		hostStatsClockStream(),
		hostRowsStream(),
	).pipe(
		Stream.map(
			([
				lastUsedHostId,
				userSelectedHostId,
				localDaemonStarting,
				localDaemonEnabled,
				{ localHostId, isResolved },
				nowMs,
				hostsQuery,
			]): UseEffectiveHostResult => {
				const knownHosts = hostsQuery.data?.filter((h) => h.host_id) ?? []
				const availableHosts = knownHosts.flatMap(
					({ host_id, organization_id, user_id, host_name, status, capabilities }): EffectiveHost[] =>
						status === 'online' && !isAttachedSessionsOnly({ capabilities })
							? [{ host_id, organization_id, user_id, host_name }]
							: [],
				)
				const hostId = pickOnlineHostId(availableHosts, userSelectedHostId, lastUsedHostId)
				const preferredHostId = pickPreferredHostId({
					hosts: knownHosts,
					userSelectedHostId,
					lastUsedHostId,
					localHostId,
					localDaemonStarting,
					localDaemonEnabled,
					nowMs,
				})
				const isColocated = Boolean(localHostId && hostId && localHostId === hostId)
				return {
					isReady: hostsQuery.isReady && isResolved,
					availableHosts,
					hasHosts: availableHosts.length > 0,
					hostId,
					preferredHostId,
					isColocated,
					localHostId,
					isRemoteHost: hostId ? !isColocated : false,
				}
			},
		),
	)
