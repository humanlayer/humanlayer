import { RPI_LABELS, type SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import type { InitialQueryBuilder } from '@tanstack/db'
import { and, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export interface TaskMostProgressedLabelResult {
	label: SessionLabel | null
	isReady: boolean
}

/**
 * Get the index of a label in the RPI progression order.
 * Higher index = more progressed. Returns -1 for unknown labels.
 */
function getLabelProgressIndex(label: SessionLabel): number {
	return RPI_LABELS.findIndex((l) => l.name === label.name)
}

export const taskMostProgressedLabelQuery = (
	q: InitialQueryBuilder,
	{ sessionsCollection }: SyncContextValue,
	taskId: string | undefined,
) => {
	if (!taskId) return undefined
	return q
		.from({ sessions: sessionsCollection })
		.select(({ sessions }) => ({
			labels: sessions.labels,
		}))
		.where(({ sessions }) => and(eq(sessions.task_id, taskId), not(eq(sessions.archived, true))))
}

// Find the most progressed label across all sessions
// TODO: Verify session.labels format - may need JSON.parse() if Electric sends as string
export function deriveMostProgressedLabel(
	sessions: ReadonlyArray<{ labels: unknown }> | undefined,
): SessionLabel | null {
	if (!sessions || sessions.length === 0) return null

	let mostProgressed: SessionLabel | null = null
	let highestIndex = -1

	for (const session of sessions) {
		const sessionLabels = session.labels as SessionLabel[] | null
		if (!sessionLabels || !Array.isArray(sessionLabels)) continue

		for (const lbl of sessionLabels) {
			const index = getLabelProgressIndex(lbl)
			if (index > highestIndex) {
				highestIndex = index
				mostProgressed = lbl
			}
		}
	}

	return mostProgressed
}

// `useTaskMostProgressedLabel(taskId)` as a Stream of its value. Key the Subscription on taskId:
//   Subscription.make('taskLabel', [taskId], ([taskId]) => taskMostProgressedLabelStream(taskId).pipe(Stream.map(toMessage)))
export const taskMostProgressedLabelStream = (
	taskId: string | undefined,
): Stream.Stream<TaskMostProgressedLabelResult> =>
	syncLiveQueryStream((q, sync) => taskMostProgressedLabelQuery(q, sync, taskId)).pipe(
		Stream.map((read) => ({ label: deriveMostProgressedLabel(read.data), isReady: read.isReady })),
	)
