import { and, count, eq, not } from '@tanstack/db'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useLaunchedSessionsCount(userId)` as a live-query Stream (Model field: `opaque<LiveQueryRead<...>>()`, initial
// `noLiveQueryRead()`); the hook's result is `read.data?.[0]?.count ?? 0`:
//   Subscription.make('launchedSessions', [userId], ([userId]) =>
//     launchedSessionsCountStream(userId).pipe(Stream.map((read) => Message.ChangedCount({ read }))))
export const launchedSessionsCountStream = (userId: string | null | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.select(({ sessions }) => ({ count: count(sessions.id) }))
			.where(({ sessions }) =>
				and(not(eq(sessions.status, 'draft')), eq(sessions.resource_owner_user_id, userId)),
			)
	})
