import { and, count, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

// `useDraftTasksCount(userId)` as a Stream of the count. Key the Subscription on `userId`.
// Ownership filter is intentional: not syncing other users' draft tasks.
export const draftTasksCountStream = (userId: string | null | undefined): Stream.Stream<number> =>
	syncLiveQueryStream((q, { tasksCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ tasks: tasksCollection })
			.select(({ tasks }) => ({ count: count(tasks.id) }))
			.where(({ tasks }) =>
				and(not(eq(tasks.archived, true)), eq(tasks.is_draft, true), eq(tasks.resource_owner_user_id, userId)),
			)
	}).pipe(
		Stream.map((read) => read.data?.[0]?.count ?? 0),
		Stream.changes,
	)
