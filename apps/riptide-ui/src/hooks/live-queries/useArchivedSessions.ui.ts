import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { compareSessionsByActivityMinute } from '@/lib/activitySorting'

// `useArchivedSessions(userId)` as a Stream of the sorted rows. Key the Subscription on `userId`:
//   Subscription.make('archived-sessions', [userId], ([userId]) => archivedSessionsStream(userId).pipe(Stream.map(Changed)))
// Ownership filter is intentional: not syncing other users' archived sessions.
export const archivedSessionsStream = (userId: string | null | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection, tasksCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.leftJoin({ tasks: tasksCollection }, ({ sessions, tasks }) => eq(sessions.task_id, tasks.id))
			.where(({ sessions }) => and(eq(sessions.archived, true), eq(sessions.resource_owner_user_id, userId)))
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
	}).pipe(Stream.map((read) => Array.from(read.data ?? []).sort(compareSessionsByActivityMinute)))
