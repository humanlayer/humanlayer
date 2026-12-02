import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useTargetDaemonVersion } from '@/hooks/use-target-daemon-version'
import { getHostUpdateState, hasOldSelfUpdater, isHostUpdatable } from '@/lib/host-update'

export type OutdatedHost = {
	hostId: string
	hostName: string | null
	daemonVersion: string | null
	isUpdatable: boolean
	hasOldSelfUpdater: boolean
	runningSessionCount: number
}

export interface OutdatedHosts {
	outdatedHosts: OutdatedHost[]
	targetDaemonVersion: string | null
	isReady: boolean
}

const outdatedHostsOf = (userId: string | undefined): Stream.Stream<OutdatedHosts> => {
	// `useTargetDaemonVersion` only reads the build config; it calls no React hook.
	const { targetDaemonVersion } = useTargetDaemonVersion()

	return syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.user_id, userId))
			.select(({ hosts }) => ({
				host_id: hosts.host_id,
				host_name: hosts.host_name,
				daemon_version: hosts.daemon_version,
				distribution: hosts.distribution,
				can_self_update: hosts.can_self_update,
				capabilities: hosts.capabilities,
				update_state: hosts.update_state,
				stats: hosts.stats,
			}))
	}).pipe(
		Stream.map(({ data, isReady }): OutdatedHosts => {
			const outdatedHosts = (data ?? [])
				.filter((host) => getHostUpdateState(host, targetDaemonVersion) === 'outdated')
				.map((host) => ({
					hostId: host.host_id,
					hostName: host.host_name,
					daemonVersion: host.daemon_version,
					isUpdatable: isHostUpdatable(host),
					hasOldSelfUpdater: hasOldSelfUpdater(host),
					runningSessionCount: host.stats?.sessionCount ?? 0,
				}))
			return { outdatedHosts, targetDaemonVersion, isReady }
		}),
	)
}

// `useOutdatedHosts()` as a Stream of its result: the signed-in user's hosts that run an outdated daemon. It follows
// the bridged auth user, as the hook followed `useAuth()`.
//   Subscription.make('outdatedHosts', outdatedHostsStream().pipe(Stream.map(toMessage)))
export const outdatedHostsStream = (): Stream.Stream<OutdatedHosts> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
		Stream.switchMap(outdatedHostsOf),
	)
