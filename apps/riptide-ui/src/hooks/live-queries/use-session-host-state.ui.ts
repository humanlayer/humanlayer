import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { type LocalDaemonLaunchPhase, useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { type HostAliasesResult, hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { hostStatsClockStream } from '@/lib/host-stats.ui'
import { getSessionHostRegistrationIdentity, type SessionHostIdentitySource } from '@/lib/session-host-identity'
import { deriveSessionHostState, type SessionHostState } from '@/lib/session-host-state'

export interface SessionHostSnapshot {
	state: SessionHostState | null
	isLocal: boolean
	hostLabel: string | null
	shortHostId: string | null
}

type HostRow = (NonNullable<Parameters<typeof deriveSessionHostState>[0]['host']> & { host_name: string | null }) | null

// What `useSessionHostState` computed once its inputs were read. Pure, so a component can also run it over its own
// Model when it holds the inputs itself.
export const sessionHostSnapshot = (input: {
	session: SessionHostIdentitySource | undefined
	isLocal: boolean
	row: HostRow
	isReady: boolean
	nowMs: number
	localPhase: LocalDaemonLaunchPhase
	aliases: HostAliasesResult['data']
}): SessionHostSnapshot => {
	const { session, isLocal, row, isReady, nowMs, localPhase, aliases } = input
	const identity = getSessionHostRegistrationIdentity(session)
	const hostId = identity?.hostId
	if (!hostId) {
		return { state: null, isLocal, hostLabel: null, shortHostId: null }
	}

	const shortHostId = hostId.substring(0, 6)
	const hostLabel = aliases?.find((alias) => alias.hostId === hostId)?.displayName ?? row?.host_name ?? shortHostId
	const state = identity && isReady ? deriveSessionHostState({ host: row, isLocal, localPhase, nowMs }) : null
	return { state, isLocal, hostLabel, shortHostId }
}

// `useSessionHostState(session)` as a Stream of its snapshot. It follows the host stats clock, the local daemon launch
// phase, the host aliases and the local host id, as the hook did. Key the Subscription on the session's primitives:
//   Subscription.make('sessionHost', [hostId, organizationId, createdBy], ([host_id, organization_id, created_by]) =>
//     sessionHostStateStream({ host_id, organization_id, created_by }).pipe(Stream.map(toMessage)))
export const sessionHostStateStream = (
	session: SessionHostIdentitySource | undefined,
): Stream.Stream<SessionHostSnapshot> => {
	const identity = getSessionHostRegistrationIdentity(session)
	const hostId = identity?.hostId
	const organizationId = identity?.organizationId
	const userId = identity?.userId

	const rows = syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!hostId || !organizationId || !userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.select(({ hosts }) => ({
				host_name: hosts.host_name,
				status: hosts.status,
				last_seen: hosts.last_seen,
				update_state: hosts.update_state,
			}))
			.where(({ hosts }) =>
				and(eq(hosts.host_id, hostId), eq(hosts.organization_id, organizationId), eq(hosts.user_id, userId)),
			)
	})

	return Stream.zipLatestAll(
		rows,
		hostStatsClockStream(),
		zustandStream(useLocalDaemonLaunchStore, (state) => state.phase),
		hostAliasesStream(),
		localHostIdStream(),
	).pipe(
		Stream.map(([result, nowMs, localPhase, aliases, localHostId]) =>
			sessionHostSnapshot({
				session,
				isLocal: isColocatedHost(localHostId, hostId),
				row: result.data?.[0] ?? null,
				isReady: result.isReady,
				nowMs,
				localPhase,
				aliases: aliases.data,
			}),
		),
	)
}
