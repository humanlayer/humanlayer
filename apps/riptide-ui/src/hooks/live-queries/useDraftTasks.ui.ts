import { and, eq, not } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

/**
 * Represents a task draft for display in the Drafts tab
 */
export interface TaskDraft {
	id: string
	name: string
	slug: string | null
	default_working_directory: string | null
	ticket_id: string | null
	ticket_description: string | null
	ticket_provider: string | null
	created_at: bigint | null
	updated_at: bigint | null
}

// `useDraftTasks(userId)` as a Stream of the draft rows, newest update first. Key the Subscription on `userId`.
// Ownership filter is intentional: not syncing other users' draft tasks.
export const draftTasksStream = (userId: string | null | undefined): Stream.Stream<TaskDraft[]> =>
	syncLiveQueryStream((q, { tasksCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) =>
				and(eq(tasks.is_draft, true), not(eq(tasks.archived, true)), eq(tasks.resource_owner_user_id, userId)),
			)
			.select(({ tasks }) => ({
				id: tasks.id,
				name: tasks.name,
				slug: tasks.slug,
				default_working_directory: tasks.default_working_directory,
				ticket_id: tasks.ticket_id,
				ticket_description: tasks.ticket_description,
				ticket_provider: tasks.ticket_provider,
				created_at: tasks.created_at,
				updated_at: tasks.updated_at,
			}))
			.orderBy(({ tasks }) => tasks.updated_at, 'desc')
	}).pipe(Stream.map((read) => read.data ?? []))
