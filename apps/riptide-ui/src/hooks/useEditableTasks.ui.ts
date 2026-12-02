import { and, eq, max, or } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export interface EditableTask {
	id: string
	name: string
	created_at: bigint | null
	updated_at: bigint | null
	default_working_directory: string | null
	resource_owner_user_id: string | null
	/** MAX(session.last_activity_at) if sessions exist, null otherwise */
	latestSessionActivity: bigint | null
}

export interface EditableTasksResult {
	readonly tasks: EditableTask[]
	readonly isReady: boolean
}

// `useEditableTasks({ limit, userId })` as a Stream of its result (schema: `opaque<EditableTasksResult>()`).
// Key the Subscription on both primitives (`limit` as a number or null):
//   Subscription.make('editableTasks', [userId, limit], ([userId, limit]) =>
//     editableTasksStream({ userId, limit: limit ?? undefined }).pipe(Stream.map(toMessage)))
export const editableTasksStream = ({
	limit,
	userId,
}: {
	readonly limit?: number
	readonly userId: string | null
}): Stream.Stream<EditableTasksResult> =>
	syncLiveQueryStream((q, sync) => {
		if (!userId) {
			return undefined
		}

		let query = q
			.from({ tasks: sync.tasksCollection })
			.leftJoin({ userAcl: sync.taskUserAclsCollection }, ({ tasks, userAcl }) => eq(tasks.id, userAcl.task_id))
			.leftJoin({ orgAcl: sync.taskOrganizationAclsCollection }, ({ tasks, orgAcl }) =>
				eq(tasks.id, orgAcl.task_id),
			)
			.leftJoin({ sessions: sync.sessionsCollection }, ({ tasks, sessions }) => eq(tasks.id, sessions.task_id))
			.where(({ tasks, userAcl, orgAcl }) =>
				and(
					eq(tasks.archived, false),
					or(
						// Owned by user
						eq(tasks.resource_owner_user_id, userId),
						// User ACL with edit permission
						and(eq(userAcl.subject_user_id, userId), eq(userAcl.permission_level, 'edit')),
						// Org ACL with edit permission (applies to all org members)
						eq(orgAcl.permission_level, 'edit'),
					),
				),
			)
			.select(({ tasks, sessions }) => ({
				id: tasks.id,
				name: tasks.name,
				created_at: tasks.created_at,
				updated_at: tasks.updated_at,
				default_working_directory: tasks.default_working_directory,
				resource_owner_user_id: tasks.resource_owner_user_id,
				latestSessionActivity: max(sessions?.last_activity_at),
			}))
			.groupBy(({ tasks }) => [
				tasks.id,
				tasks.name,
				tasks.created_at,
				tasks.updated_at,
				tasks.default_working_directory,
				tasks.resource_owner_user_id,
			])
			.orderBy(({ tasks }) => tasks.updated_at, 'desc')

		if (limit !== undefined && limit > 0) {
			query = query.limit(limit)
		}

		return query
	}).pipe(
		Stream.map(({ data, isReady }): EditableTasksResult => {
			// Sort with 15-second bucketing to stabilize order during parallel execution
			const sorted = data
				? [...data].sort((a, b) => {
						const tsA = Number(a.latestSessionActivity || a.updated_at)
						const tsB = Number(b.latestSessionActivity || b.updated_at)
						const bucketA = Math.floor(tsA / 15000)
						const bucketB = Math.floor(tsB / 15000)
						if (bucketB !== bucketA) {
							return bucketB - bucketA
						}
						return Number(b.created_at) - Number(a.created_at)
					})
				: []
			// SAFETY: the select above has exactly EditableTask's fields.
			return { tasks: sorted as EditableTask[], isReady }
		}),
	)
