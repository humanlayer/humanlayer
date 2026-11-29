import { and, count, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useActiveSessionsCount(userId)` as a Stream of the count: the sessions the user owns that are neither archived nor
// drafts. Ownership filter is intentional: only the user's own sessions count for the Sessions tab.
//   Subscription.make('activeSessionsCount', [userId], ([userId]) =>
//     activeSessionsCountStream(userId).pipe(Stream.map(toMessage)))
export const activeSessionsCountStream = (userId?: string | null): Stream.Stream<number> =>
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
					not(eq(sessions.status, 'draft')),
					eq(sessions.resource_owner_user_id, userId),
				),
			)
	}).pipe(
		Stream.map((read) => read.data?.[0]?.count ?? 0),
		Stream.changes,
	)
