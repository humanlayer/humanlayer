import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { and, eq, or } from '@tanstack/db'
import { Effect, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import { type SessionActionsUser, sessionActions } from '@/hooks/useSessionActions.ui'
import { cleanupPtyForSession } from '@/integrations/desktop/pty'

// `useSessionTaskAssignment({ session, onDone })`, as a Stream and a Command body.
//   - `taskOptions` is `sessionTaskOptionsStream(session.task_id)` (the Model field holds
//     `opaque<ReadonlyArray<SessionTaskOption>>()`, initial `[]`). The query closes over the session's task id: key the
//     Subscription on it, so it restarts when the session moves.
//       Subscription.make('task-options', [session.task_id], ([taskId]) =>
//         sessionTaskOptionsStream(taskId).pipe(Stream.map((options) => Message.ChangedTaskOptions({ options }))))
//   - `handleTaskChange(taskId)`: when `taskId === session.task_id` only `onDone()` ran. Otherwise `onDone()` and then
//     `assignSessionTask(user, ...)` (`user` is what `useSessionActions()` read from `useUserInfo()`: hold
//     `userInfoStream()` in the Model). `onDone` is the caller's: emit its event in the same `update`.

export interface SessionTaskOption {
	readonly id: string
	readonly name: string
	readonly archived: boolean
}

// Users can move their sessions to active tasks they own. The current task stays visible even when it is archived or
// shared so the dialog has context.
export const sessionTaskOptionsStream = (
	currentTaskId: string | null,
): Stream.Stream<ReadonlyArray<SessionTaskOption>> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
		Stream.switchMap((userId) =>
			syncLiveQueryStream((q, { tasksCollection }) => {
				if (!userId) {
					return undefined
				}
				return q
					.from({ tasks: tasksCollection })
					.where(({ tasks }) => {
						const ownedActiveTask = and(eq(tasks.resource_owner_user_id, userId), eq(tasks.archived, false))
						return currentTaskId ? or(ownedActiveTask, eq(tasks.id, currentTaskId)) : ownedActiveTask
					})
					.orderBy(({ tasks }) => tasks.updated_at, 'desc')
			}),
		),
		Stream.map((read) =>
			(read.data ?? []).map((task) => ({ id: task.id, name: task.name, archived: task.archived })),
		),
	)

export interface SessionTaskAssignment {
	readonly sessionId: string
	// The session's task before the change.
	readonly currentTaskId: string | null
	readonly taskId: string | null
}

// Adds, moves or removes the session. The write is optimistic and its failure is toasted, so this resolves at once.
export const assignSessionTask = (
	user: SessionActionsUser,
	{ sessionId, currentTaskId, taskId }: SessionTaskAssignment,
): Effect.Effect<void> =>
	Effect.sync(() => {
		// Clean up session-scoped terminal before transitioning to task-scoped
		if (!currentTaskId) {
			cleanupPtyForSession(sessionId)
			useTerminalStore.getState().clearTerminalState(sessionId)
		}
		const transaction = sessionActions(user).updateSessionTask({ sessionId, taskId })
		void transaction.isPersisted.promise
			.then(() => {
				if (!taskId) {
					toast.success('Removed from task')
				} else if (!currentTaskId) {
					toast.success('Added to task')
				} else {
					toast.success('Changed task')
				}
			})
			.catch(() => toast.error('Failed to update task'))
	})
