import { and, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { compareSessionsByActivityMinute } from '@/lib/activitySorting'

// `useActiveSessions(userId)` as a Stream of the sorted sessions, each with its task name (LEFT JOIN), ordered by
// activity minute. Ownership filter is intentional: only the user's own sessions. Schema: `opaque<Array<ActiveSession>>()`.
//   Subscription.make('activeSessions', [userId], ([userId]) =>
//     activeSessionsStream(userId).pipe(Stream.map(toMessage)))
export const activeSessionsStream = (userId?: string | null) =>
	syncLiveQueryStream((q, { sessionsCollection, tasksCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.leftJoin({ tasks: tasksCollection }, ({ sessions, tasks }) => eq(sessions.task_id, tasks.id))
			.where(({ sessions }) =>
				and(
					not(eq(sessions.archived, true)),
					not(eq(sessions.status, 'draft')),
					eq(sessions.resource_owner_user_id, userId),
				),
			)
			.select(({ sessions, tasks }) => ({
				id: sessions.id,
				status: sessions.status,
				title: sessions.title,
				summary: sessions.summary,
				prompt: sessions.prompt,
				model: sessions.model,
				working_directory: sessions.working_directory,
				created_at: sessions.created_at,
				last_activity_at: sessions.last_activity_at,
				archived: sessions.archived,
				permissions_mode: sessions.permissions_mode,
				task_id: sessions.task_id,
				labels: sessions.labels,
				taskName: tasks?.name,
			}))
	}).pipe(
		Stream.map((read) => {
			const activeSessions = read.data
			return activeSessions ? [...activeSessions].sort(compareSessionsByActivityMinute) : []
		}),
	)

export type ActiveSession = Stream.Success<ReturnType<typeof activeSessionsStream>>[number]
