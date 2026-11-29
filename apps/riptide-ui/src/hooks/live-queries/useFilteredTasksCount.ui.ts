import { eq } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { isTaskEligible, matchesTaskScope, type TaskScope } from '@/lib/tasks/taskScope'

// `useFilteredTasksCount` as two live-query Streams and a pure step. Hold each read in the Model
// (`opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`), then `filteredTasksCountOf(tasks.data, sessions.data, scope)` in `view`:
//   Subscription.make('filteredTasks', filteredTaskRowsStream().pipe(Stream.map((read) => Message.ChangedTasks({ read }))))
//   Subscription.make('filteredTaskSessions', [needsSessions], ([needsSessions]) =>
//     filteredTaskSessionRowsStream(needsSessions).pipe(Stream.map((read) => Message.ChangedSessions({ read }))))
// with `needsSessions = scope.mode === 'mine'`.
export const filteredTaskRowsStream = () =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => eq(tasks.archived, false))
			.select(({ tasks }) => ({
				id: tasks.id,
				archived: tasks.archived,
				is_draft: tasks.is_draft,
				resource_owner_user_id: tasks.resource_owner_user_id,
			})),
	)

// Session creators are only needed to resolve Mine membership.
export const filteredTaskSessionRowsStream = (needsSessions: boolean) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!needsSessions) {
			return undefined
		}
		return q.from({ sessions: sessionsCollection }).select(({ sessions }) => ({
			task_id: sessions.task_id,
			created_by: sessions.created_by,
		}))
	})

interface TaskRow {
	readonly id: string
	readonly archived: boolean
	readonly is_draft: boolean
	readonly resource_owner_user_id: string
}

interface SessionRow {
	readonly task_id: string | null
	readonly created_by: string | null
}

// The hook's `useMemo` body.
export const filteredTasksCountOf = (
	taskRows: ReadonlyArray<TaskRow> | undefined,
	sessionRows: ReadonlyArray<SessionRow> | undefined,
	scope: TaskScope,
): number => {
	const creatorsByTaskId = new Map<string, Array<string | null>>()
	for (const session of sessionRows ?? []) {
		if (!session.task_id) {
			continue
		}
		const bucket = creatorsByTaskId.get(session.task_id)
		if (bucket) {
			bucket.push(session.created_by)
		} else {
			creatorsByTaskId.set(session.task_id, [session.created_by])
		}
	}

	let total = 0
	for (const task of taskRows ?? []) {
		if (!isTaskEligible(task, scope)) {
			continue
		}
		if (!matchesTaskScope(task, creatorsByTaskId.get(task.id) ?? [], scope)) {
			continue
		}
		total += 1
	}
	return total
}
