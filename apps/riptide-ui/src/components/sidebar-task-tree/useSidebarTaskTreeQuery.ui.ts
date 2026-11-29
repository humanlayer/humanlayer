import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { standaloneSessionsStream } from '@/hooks/useStandaloneSessions.ui'
import { tasksByRecencyStream } from '@/hooks/useTasksByRecency.ui'

import {
	buildSidebarTasks,
	EMPTY_SESSION_ROWS,
	isActiveSidebarSessionRow,
	type SidebarSessionRow,
	type SidebarTaskTreeQueryResult,
	toSidebarTaskRow,
} from './useSidebarTaskTreeQuery'

// Disabled (a read with `isReady: true` and no data) while there is no user.
const sidebarSessionRowsStream = (userId: string | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!userId) {
			return undefined
		}

		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => and(eq(sessions.archived, false), not(eq(sessions.status, 'draft'))))
			.select(({ sessions }) => ({
				sessionId: sessions.id,
				taskId: sessions.task_id,
				ownerUserId: sessions.resource_owner_user_id,
				hostId: sessions.host_id,
				sessionName: sessions.title,
				sessionTitle: sessions.summary,
				sessionStatus: sessions.status,
				sessionCreatedAt: sessions.created_at,
				sessionLastActivityAt: sessions.last_activity_at,
				messageCount: sessions.num_events,
				labels: sessions.labels,
			}))
			.orderBy(({ sessions }) => sessions.last_activity_at, 'desc')
	})

// `useSidebarTaskTreeQuery()` as a Stream of its result (Model field: `opaque<SidebarTaskTreeQueryResult>()`, initial
// `{ tasks: [], standaloneSessions: [], isReady: false, isLoading: true, taskCount: 0, sessionCount: 0 }`). The hook read
// the user from `useAuth()`, so key the Subscription on the id (`bridgeStream(AuthBridge)` gives it):
//   Subscription.make('sidebarTaskTree', [userId ?? null], ([userId]) =>
//     sidebarTaskTreeQueryStream(userId ?? undefined).pipe(Stream.map((result) => Message.ChangedTaskTree({ result }))))
// The tasks (20 by recency), their sessions, the standalone sessions (5) and the unread set are joined as the hook did.
export const sidebarTaskTreeQueryStream = (userId: string | undefined): Stream.Stream<SidebarTaskTreeQueryResult> =>
	Stream.zipLatestAll(
		tasksByRecencyStream({ includeSessionsCreatedBy: userId, limit: 20 }),
		sidebarSessionRowsStream(userId),
		standaloneSessionsStream({ userId, limit: 5 }),
		zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
	).pipe(
		Stream.map(([tasksByRecency, sessionsQuery, standalone, unreadSessionIds]) => {
			const visibleTaskRows = tasksByRecency.tasks.map(toSidebarTaskRow)
			// SAFETY: the select above returns exactly the SidebarSessionRow fields; the cast only widens the nullable columns' brand types.
			const rows = (sessionsQuery.data ?? EMPTY_SESSION_ROWS) as SidebarSessionRow[]
			const sessionRows = rows.filter(isActiveSidebarSessionRow)
			const tasks = buildSidebarTasks(visibleTaskRows, sessionRows, unreadSessionIds)
			const visibleTaskIds = new Set(visibleTaskRows.map((task) => task.taskId))
			const sessionCount = sessionRows.reduce(
				(total, row) => total + (row.taskId && visibleTaskIds.has(row.taskId) ? 1 : 0),
				0,
			)
			const hasVisibleTasks = visibleTaskRows.length > 0
			const sessionsReady = !hasVisibleTasks || sessionsQuery.isReady

			return {
				tasks,
				standaloneSessions: standalone.sessions,
				isReady: tasksByRecency.isReady && sessionsReady && standalone.isReady,
				isLoading: !tasksByRecency.isReady || (hasVisibleTasks && sessionsQuery.isLoading),
				taskCount: visibleTaskRows.length,
				sessionCount,
			}
		}),
	)
