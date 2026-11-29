import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { unreadTaskIdsStream } from '@/hooks/live-queries/useUnreadTaskIds.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'

import {
	getHorizontalTabPresentation,
	getHorizontalTabRoute,
	type HorizontalTabPresentation,
} from './horizontalTabPresentation'

const samePresentation = (left: HorizontalTabPresentation, right: HorizontalTabPresentation): boolean =>
	left.label === right.label &&
	left.icon === right.icon &&
	JSON.stringify(left.indicator) === JSON.stringify(right.indicator)

// `useHorizontalTabPresentation(href)` as a Stream of its value: the label, icon and status of a tab for its route. The
// Model field holds `opaque<HorizontalTabPresentation>()`; start it from `getHorizontalTabPresentation({ href })`, which is
// what the hook answers before its queries have rows. Key the Subscription on the href:
//   Subscription.make('presentation', [href], ([href]) =>
//     horizontalTabPresentationStream(href).pipe(Stream.map((presentation) => Message.ChangedPresentation({ presentation }))))
export const horizontalTabPresentationStream = (href: string): Stream.Stream<HorizontalTabPresentation> => {
	const route = getHorizontalTabRoute(href)
	const taskId = route.kind === 'task' ? route.taskId : undefined
	const sessionId = route.kind === 'session' ? route.sessionId : undefined

	const tasks = syncLiveQueryStream((q, { tasksCollection }) =>
		taskId ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	)
	const sessions = syncLiveQueryStream((q, { sessionsCollection }) =>
		sessionId
			? q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId))
			: undefined,
	)
	const taskSessions = syncLiveQueryStream((q, { sessionsCollection }) =>
		taskId
			? q
					.from({ sessions: sessionsCollection })
					.where(({ sessions }) =>
						and(
							eq(sessions.task_id, taskId),
							not(eq(sessions.archived, true)),
							not(eq(sessions.status, 'draft')),
						),
					)
					.select(({ sessions }) => ({
						status: sessions.status,
						lastActivityAt: sessions.last_activity_at,
					}))
			: undefined,
	)

	return Stream.zipLatestAll(
		tasks,
		sessions,
		taskSessions,
		zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
		unreadTaskIdsStream(),
	).pipe(
		Stream.map(([taskRead, sessionRead, taskSessionRead, unreadSessionIds, unreadTaskIds]) => {
			const task = taskRead.data?.[0]
			const session = sessionRead.data?.[0]
			return getHorizontalTabPresentation({
				href,
				task,
				session: session
					? {
							title: session.title,
							summary: session.summary,
							status: session.status,
							lastActivityAt: session.last_activity_at,
						}
					: undefined,
				taskSessions: taskSessionRead.data ?? [],
				isUnread: sessionId ? unreadSessionIds.has(sessionId) : false,
				isTaskUnread: taskId ? unreadTaskIds.has(taskId) : false,
			})
		}),
		Stream.changesWith(samePresentation),
	)
}
