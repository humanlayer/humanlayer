import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { pathParamStream } from '@/effect-ui/router.ui'

// `useTaskIdFromRouteParams()` as a Stream of its value (Model field: `Schema.UndefinedOr(Schema.String)`):
//   Subscription.make('taskIdFromRoute', taskIdFromRouteParamsStream().pipe(Stream.map((taskId) => Message.ChangedTaskId({ taskId }))))
// Gets the task_id from route params.
// Supports both direct taskId param and sessionId param (queries session for task_id).
export const taskIdFromRouteParamsStream = (): Stream.Stream<string | undefined> =>
	Stream.zipLatestAll(pathParamStream('taskId'), pathParamStream('sessionId')).pipe(
		Stream.changesWith(
			([taskIdA, sessionIdA], [taskIdB, sessionIdB]) => taskIdA === taskIdB && sessionIdA === sessionIdB,
		),
		Stream.switchMap(([directTaskId, sessionId]) =>
			syncLiveQueryStream((q, { sessionsCollection }) =>
				!directTaskId && sessionId
					? q
							.from({ sessions: sessionsCollection })
							.where(({ sessions }) => eq(sessions.id, sessionId))
							.select(({ sessions }) => ({
								task_id: sessions.task_id,
							}))
					: undefined,
			).pipe(Stream.map((read) => directTaskId ?? read.data?.[0]?.task_id ?? undefined)),
		),
		Stream.changes,
	)
