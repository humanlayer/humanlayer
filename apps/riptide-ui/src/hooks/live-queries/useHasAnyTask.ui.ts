import { and, eq, not, or } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useHasAnyTask(userId)` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); the hook's result is `{ hasTask: (read.data?.length ?? 0) > 0, isReady: read.isReady }`:
//   Subscription.make('hasAnyTask', [userId], ([userId]) =>
//     hasAnyTaskStream(userId).pipe(Stream.map((read) => Message.ChangedTasks({ read }))))
export const hasAnyTaskStream = (userId: string | null | undefined) =>
	syncLiveQueryStream((q, { tasksCollection, sessionsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ tasks: tasksCollection })
			.leftJoin({ sessions: sessionsCollection }, ({ tasks, sessions }) => eq(tasks.id, sessions.task_id))
			.where(({ tasks, sessions }) =>
				and(
					not(eq(tasks.archived, true)),
					not(eq(tasks.is_draft, true)),
					or(eq(tasks.resource_owner_user_id, userId), eq(sessions.created_by, userId)),
				),
			)
			.groupBy(({ tasks }) => tasks.id)
			.select(({ tasks }) => ({ id: tasks.id }))
	})

// `useHasAnyOrgTask()` as a live-query Stream, read the same way:
//   Subscription.make('hasAnyOrgTask', hasAnyOrgTaskStream().pipe(Stream.map((read) => Message.ChangedOrgTasks({ read }))))
export const hasAnyOrgTaskStream = () =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q.from({ tasks: tasksCollection }).select(({ tasks }) => ({ id: tasks.id })),
	)
