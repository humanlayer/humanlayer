import { and, eq, type InitialQueryBuilder, not } from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export interface TaskStatuses {
	needsApprovalCount: number
	mostRecentSessionFailed: boolean
	lostCount: number
	runningCount: number
	pendingCount: number
	waitingForWorkspaceCount: number
	interruptRequestedCount: number
	isReady: boolean
}

export const taskStatusesQuery = (
	q: InitialQueryBuilder,
	{ sessionsCollection }: SyncContextValue,
	taskId: string | undefined,
) => {
	if (!taskId) return undefined
	return q
		.from({ sessions: sessionsCollection })
		.select(({ sessions }) => ({
			status: sessions.status,
			last_activity_at: sessions.last_activity_at,
		}))
		.where(({ sessions }) => and(eq(sessions.task_id, taskId), not(eq(sessions.archived, true))))
}

export type TaskStatusSession = { status: string | null; last_activity_at: bigint | null }

export function deriveTaskStatuses(
	sessions: ReadonlyArray<TaskStatusSession> | undefined,
): Omit<TaskStatuses, 'isReady'> {
	let needsApprovalCount = 0
	let lostCount = 0
	let runningCount = 0
	let pendingCount = 0
	let waitingForWorkspaceCount = 0
	let interruptRequestedCount = 0
	let mostRecentStatus: string | null = null
	let mostRecentLastActivityAt = Number.NEGATIVE_INFINITY

	for (const session of sessions ?? []) {
		switch (session.status) {
			case 'needs_approval':
				needsApprovalCount += 1
				break
			case 'running':
			case 'waiting_for_usage_limit':
				runningCount += 1
				break
			case 'lost':
				lostCount += 1
				break
			case 'ready_for_launch':
			case 'launching':
			case 'resuming':
				pendingCount += 1
				break
			case 'waiting_for_workspace':
				waitingForWorkspaceCount += 1
				break
			case 'interrupt_requested':
				interruptRequestedCount += 1
				break
		}

		const lastActivityAt =
			session.last_activity_at == null ? Number.NEGATIVE_INFINITY : Number(session.last_activity_at)

		if (lastActivityAt > mostRecentLastActivityAt) {
			mostRecentLastActivityAt = lastActivityAt
			mostRecentStatus = session.status
		}
	}

	return {
		needsApprovalCount,
		mostRecentSessionFailed: mostRecentStatus === 'failed',
		lostCount,
		runningCount,
		pendingCount,
		waitingForWorkspaceCount,
		interruptRequestedCount,
	}
}

// `useTaskStatuses(taskId)` as a Stream of its value. Key the Subscription on taskId:
//   Subscription.make('taskStatuses', [taskId], ([taskId]) => taskStatusesStream(taskId).pipe(Stream.map(toMessage)))
export const taskStatusesStream = (taskId: string | undefined): Stream.Stream<TaskStatuses> =>
	syncLiveQueryStream((q, sync) => taskStatusesQuery(q, sync, taskId)).pipe(
		Stream.map((read) => ({ ...deriveTaskStatuses(read.data), isReady: read.isReady })),
	)
