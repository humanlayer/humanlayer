import { and, count, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useDraftSessionsCount(userId)` as a Stream of the count. Key the Subscription on `userId`.
// Ownership filter is intentional: not syncing other users' draft sessions.
export const draftSessionsCountStream = (userId: string | null | undefined): Stream.Stream<number> =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.select(({ sessions }) => ({ count: count(sessions.id) }))
			.where(({ sessions }) =>
				and(
					not(eq(sessions.archived, true)),
					eq(sessions.status, 'draft'),
					eq(sessions.resource_owner_user_id, userId),
				),
			)
	}).pipe(
		Stream.map((read) => read.data?.[0]?.count ?? 0),
		Stream.changes,
	)
