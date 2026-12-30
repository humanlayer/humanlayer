import { artifacts } from '@humanlayer/db/tables/artifacts'
import { and, arrayContains, desc, eq, or, sql } from 'drizzle-orm'
import { Effect } from 'effect'

import type { PostgresTransaction } from '../services/postgres/postgres-db.service'

interface PathInTask {
	taskId: string
	organizationId: string
	path: string
}

/**
 * The artifact a path in a task stands for: the one that has that name now, or else one that was moved
 * away from it, so older links keep working. If several were, the one created last.
 */
export const findArtifactByPath = Effect.fn('artifacts.find_by_path')(function* (
	tx: PostgresTransaction,
	{ taskId, organizationId, path, includeDeleted }: PathInTask & { includeDeleted: boolean },
) {
	const isHereNow = eq(artifacts.file_name, path)
	const [found] = yield* tx.query(
		tx.client
			.select()
			.from(artifacts)
			.where(
				and(
					eq(artifacts.task_id, taskId),
					eq(artifacts.organization_id, organizationId),
					or(isHereNow, arrayContains(artifacts.former_names, [path])),
					includeDeleted ? undefined : eq(artifacts.is_deleted, false),
				),
			)
			.orderBy(desc(sql`${isHereNow}`), artifacts.is_deleted, desc(artifacts.created_at), desc(artifacts.id))
			.limit(1),
	)
	return found
})
