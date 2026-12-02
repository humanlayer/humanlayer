import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { and, eq, gt, not } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useExistingSessionForNextStep` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); read the sibling with `siblingSessionIdOf(read.data, targetLabel)` and `isReady` off the read.
// `cutoffMs` is `bigintToNumber(createdAfter) ?? null`. Key the Subscription on all four primitives:
//   Subscription.make('existingSession', [taskId, targetLabel, cutoffMs, excludeSessionId], (deps) =>
//     existingSessionForNextStepStream(...).pipe(Stream.map((read) => Message.ChangedSessions({ read }))))
export const existingSessionForNextStepStream = (input: {
	readonly taskId: string | null | undefined
	readonly targetLabel: string | null
	readonly cutoffMs: number | null
	readonly excludeSessionId: string | null | undefined
}) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		const { taskId, targetLabel, cutoffMs, excludeSessionId } = input
		if (!taskId || !targetLabel) {
			return undefined
		}

		let query = q
			.from({ sessions: sessionsCollection })
			.select(({ sessions }) => ({
				id: sessions.id,
				labels: sessions.labels,
			}))
			.where(({ sessions }) => and(eq(sessions.task_id, taskId), not(eq(sessions.archived, true))))

		if (excludeSessionId) {
			query = query.where(({ sessions }) => not(eq(sessions.id, excludeSessionId)))
		}

		if (cutoffMs !== null) {
			query = query.where(({ sessions }) => gt(sessions.created_at, BigInt(cutoffMs)))
		}

		return query
	})

// The hook's `useMemo` body.
export const siblingSessionIdOf = (
	sessions: ReadonlyArray<{ readonly id: string; readonly labels: unknown }> | undefined,
	targetLabel: string | null,
): string | null => {
	if (!sessions || !targetLabel) {
		return null
	}
	const match = sessions.find((s) => {
		// SAFETY: the labels column holds a JSON array of session labels.
		const labels = (Array.isArray(s.labels) ? s.labels : []) as SessionLabel[]
		return labels.some((l) => l.name === targetLabel)
	})

	return match?.id ?? null
}
