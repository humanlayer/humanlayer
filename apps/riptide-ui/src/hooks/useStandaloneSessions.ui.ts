import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq, isNull, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'

import { formatRelativeDate, toSidebarSessionStatus } from './useStandaloneSessions'

// Sessions without an associated task. Disabled (a read with `isReady: true` and no data) while there is no user.
export const standaloneSessionRowsStream = (userId: string | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) =>
				and(
					isNull(sessions.task_id),
					eq(sessions.archived, false),
					eq(sessions.resource_owner_user_id, userId),
					not(eq(sessions.status, 'draft')),
				),
			)
			.select(({ sessions }) => ({
				id: sessions.id,
				owner_user_id: sessions.resource_owner_user_id,
				host_id: sessions.host_id,
				title: sessions.title,
				summary: sessions.summary,
				status: sessions.status,
				created_at: sessions.created_at,
				last_activity_at: sessions.last_activity_at,
				num_events: sessions.num_events,
			}))
			.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
	})

type StandaloneRow = NonNullable<Stream.Success<ReturnType<typeof standaloneSessionRowsStream>>['data']>[number]

// The hook's `useMemo` body: sorted with 15-second bucketing to stabilize order during parallel execution.
export const standaloneSessionsOf = (
	data: ReadonlyArray<StandaloneRow> | undefined,
	limit: number,
	unreadSessionIds: ReadonlySet<string>,
): SidebarSession[] => {
	if (!data) {
		return []
	}

	const sorted = [...data].sort((a, b) => {
		const tsA = Number(a.last_activity_at ?? a.created_at)
		const tsB = Number(b.last_activity_at ?? b.created_at)
		const bucketA = Math.floor(tsA / 15000)
		const bucketB = Math.floor(tsB / 15000)
		if (bucketB !== bucketA) {
			return bucketB - bucketA
		}
		return Number(b.created_at) - Number(a.created_at)
	})

	const limited = limit > 0 ? sorted.slice(0, limit) : sorted

	return limited.map((row) => ({
		id: row.id,
		name: row.title || row.summary || 'Untitled session',
		ownerUserId: row.owner_user_id,
		hostId: row.host_id,
		status: toSidebarSessionStatus(row.status),
		createdAt: formatRelativeDate(row.last_activity_at ?? row.created_at),
		messageCount: row.num_events ?? undefined,
		isUnread: unreadSessionIds.has(row.id),
	}))
}

export interface StandaloneSessionsState {
	readonly sessions: SidebarSession[]
	readonly isReady: boolean
}

// `useStandaloneSessions({ userId, limit })` as a Stream of its value (Model field: `opaque<StandaloneSessionsState>()`,
// initial `{ sessions: [], isReady: false }`); `limit` defaults to 5 as in the hook:
//   Subscription.make('standaloneSessions', [userId ?? null, limit], ([userId, limit]) =>
//     standaloneSessionsStream({ userId: userId ?? undefined, limit }).pipe(Stream.map((state) => Message.ChangedSessions({ state }))))
export const standaloneSessionsStream = (options: {
	readonly userId: string | undefined
	readonly limit?: number
}): Stream.Stream<StandaloneSessionsState> => {
	const { userId, limit = 5 } = options
	return Stream.zipLatestAll(
		standaloneSessionRowsStream(userId),
		zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
	).pipe(
		Stream.map(([read, unreadSessionIds]) => ({
			sessions: standaloneSessionsOf(read.data, limit, unreadSessionIds),
			isReady: read.isReady,
		})),
	)
}
