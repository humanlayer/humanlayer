import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'
import { hostStatsClockStream } from '@/lib/host-stats.ui'

import { isLocalDaemonStarting, useLocalDaemonLaunchStore } from './stores/localDaemonLaunchStore'
import { useNewTaskFormStore } from './stores/newTaskFormStore'
import { useSettingsStore } from './stores/settingsStore'
import { localHostIdStateStream } from './use-colocated.ui'
import {
	type EffectiveHost,
	pickOnlineHostId,
	pickPreferredHostId,
	type UseEffectiveHostResult,
} from './use-effective-host'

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
