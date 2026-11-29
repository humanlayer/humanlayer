import { and, eq, max } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useRecentDirectories(hostId, userId)` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); read the paths with `recentDirectoriesOf(read.data)`:
//   Subscription.make('recentDirectories', [hostId ?? null, userId ?? null], ([hostId, userId]) =>
//     recentDirectoriesStream(hostId, userId).pipe(Stream.map((read) => Message.ChangedDirectories({ read }))))
export const recentDirectoriesStream = (hostId: string | null | undefined, userId: string | null | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!hostId || !userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => and(eq(sessions.host_id, hostId), eq(sessions.created_by, userId)))
			.groupBy(({ sessions }) => sessions.working_directory)
			.select(({ sessions }) => ({
				working_directory: sessions.working_directory,
				last_used: max(sessions.last_activity_at),
			}))
	})

interface RecentDirectoryRow {
	readonly working_directory: string | null
	readonly last_used: bigint | number | null | undefined
}

// Fetches unique working directories from sessions, ordered by most recent usage, limited to 100.
export const recentDirectoriesOf = (data: ReadonlyArray<RecentDirectoryRow> | undefined): string[] => {
	const recentDirectories = data ?? []
	// TanStack DB 0.6 requires an order-by index for ordered snapshots with limits: sort and cap client-side instead.
	return [...recentDirectories]
		.sort((a, b) => {
			const aLastUsed = Number(a.last_used ?? 0n)
			const bLastUsed = Number(b.last_used ?? 0n)
			if (bLastUsed !== aLastUsed) {
				return bLastUsed - aLastUsed
			}
			return (a.working_directory ?? '').localeCompare(b.working_directory ?? '')
		})
		.map((row) => row.working_directory)
		.filter((dir): dir is string => dir !== null && dir !== '')
		.slice(0, 100)
}
