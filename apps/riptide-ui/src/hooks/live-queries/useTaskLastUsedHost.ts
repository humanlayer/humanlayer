import { and, eq, type InitialQueryBuilder } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/app/live-query'
import type { SyncContextValue } from '@/components/providers/SyncProvider'

export const taskLastUsedHostQuery = (
	q: InitialQueryBuilder,
	{ sessionsCollection }: SyncContextValue,
	taskId: string | null,
	userId: string | null | undefined,
) => {
	if (!taskId || !userId) return undefined
	return q
		.from({ sessions: sessionsCollection })
		.where(({ sessions }) => and(eq(sessions.task_id, taskId), eq(sessions.created_by, userId)))
		.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
		.limit(1)
		.select(({ sessions }) => ({
			host_id: sessions.host_id,
		}))
}

// `useTaskLastUsedHost(taskId, userId)` as a Stream of `{ hostId, isReady }`. Key the Subscription on [taskId, userId]:
//   Subscription.make('lastUsedHost', [taskId, userId], ([taskId, userId]) => taskLastUsedHostStream(taskId, userId).pipe(Stream.map(toMessage)))
export const taskLastUsedHostStream = (taskId: string | null, userId: string | null | undefined) =>
	syncLiveQueryStream((q, sync) => taskLastUsedHostQuery(q, sync, taskId, userId)).pipe(
		Stream.map((read) => ({ hostId: read.data?.[0]?.host_id ?? null, isReady: read.isReady })),
	)
