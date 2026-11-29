import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'

import { isColocatedHost, localHostIdStateStream } from './use-colocated.ui'
import { hostAliasesStream } from './use-host-aliases.ui'

// `useCodingAgentSetupHost(hostId)` as a Stream of its value (null while there is no host id). Key the Subscription on `hostId`:
//   Subscription.make('setupHost', [hostId], ([hostId]) => codingAgentSetupHostStream(hostId).pipe(Stream.map(toMessage)))
export const codingAgentSetupHostStream = (
	hostId: string | null | undefined,
): Stream.Stream<CodingAgentSetupHost | null> => {
	if (!hostId) {
		return Stream.make(null)
	}
	const hosts = bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
		Stream.switchMap((userId) =>
			syncLiveQueryStream((q, sync) => {
				if (!userId) {
					return undefined
				}
				return q
					.from({ hosts: sync.onlineHostsCollection })
					.where(({ hosts }) => and(eq(hosts.host_id, hostId), eq(hosts.user_id, userId)))
					.select(({ hosts }) => ({ host_name: hosts.host_name }))
			}),
		),
	)
	return Stream.zipLatestAll(hosts, hostAliasesStream(), localHostIdStateStream()).pipe(
		Stream.map(([hostsRead, aliases, localHost]): CodingAgentSetupHost => {
			const name =
				aliases.data?.find((alias) => alias.hostId === hostId)?.displayName ??
				hostsRead.data?.[0]?.host_name ??
				hostId.substring(0, 6)
			return { id: hostId, name, isColocated: isColocatedHost(localHost.localHostId, hostId) }
		}),
		Stream.changesWith(
			(left, right) => left.id === right.id && left.name === right.name && left.isColocated === right.isColocated,
		),
	)
}
