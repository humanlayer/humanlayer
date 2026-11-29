import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import type { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { type LocalDaemonLaunchPhase, useLocalDaemonLaunchStore } from '@/hooks/stores/localDaemonLaunchStore'
import { deriveHostState, type HostLaunchTarget } from '@/lib/host-state'

// `useLauncherSelectedHost(control)` as a Stream, an Effect-free function and one store read. The component that used
// the hook keeps these in its Model (`hostId` is the form's `hostId`, `userId` is `useAuth().user?.id`):
//
//   hostRead     `launcherSelectedHostStream(userId, hostId)`, keyed on both (`[userId, hostId]`)
//   aliases      `hostAliasesStream()` (`use-host-aliases.ui.ts`)
//   localHostId  `localHostIdStream()` (`use-colocated.ui.ts`)
//   localPhase   `localDaemonLaunchPhaseStream()`
//   nowMs        `hostStatsClockStream()` (`lib/host-stats.ui.ts`)
//
// then calls `resolveLauncherSelectedHost` in `view` or `update`.
export const launcherSelectedHostStream = (userId: string | null, hostId: string | null) =>
	syncLiveQueryStream((q, sync) => {
		if (!userId || !hostId) {
			return undefined
		}
		return q
			.from({ hosts: sync.onlineHostsCollection })
			.where(({ hosts }) => and(eq(hosts.user_id, userId), eq(hosts.host_id, hostId)))
			.select(({ hosts }) => ({
				host_name: hosts.host_name,
				status: hosts.status,
				last_seen: hosts.last_seen,
				update_state: hosts.update_state,
			}))
	})

export type LauncherSelectedHostRead = Stream.Success<ReturnType<typeof launcherSelectedHostStream>>

// `useLocalDaemonLaunchStore((state) => state.phase)`.
export const localDaemonLaunchPhaseStream = (): Stream.Stream<LocalDaemonLaunchPhase> =>
	zustandStream(useLocalDaemonLaunchStore, (state) => state.phase)

// What the hook returned, from what it read: null while there is no host or its row has not loaded.
export const resolveLauncherSelectedHost = (input: {
	readonly hostId: string | null
	readonly hostRead: LauncherSelectedHostRead
	readonly aliases: ReadonlyArray<{ readonly hostId: string; readonly displayName: string }> | undefined
	readonly localHostId: string | null
	readonly localPhase: LocalDaemonLaunchPhase
	readonly nowMs: number
}): HostLaunchTarget | null => {
	const { hostId, hostRead, aliases, localHostId, localPhase, nowMs } = input
	if (!hostId || !hostRead.isReady) {
		return null
	}
	const row = hostRead.data?.[0] ?? null
	const isLocal = hostId === localHostId
	return {
		state: deriveHostState({ host: row, isLocal, localPhase, nowMs }),
		registered: row !== null,
		hostLabel:
			aliases?.find((alias) => alias.hostId === hostId)?.displayName ??
			row?.host_name ??
			(isLocal ? 'This device' : hostId.substring(0, 6)),
		isLocal,
	}
}
