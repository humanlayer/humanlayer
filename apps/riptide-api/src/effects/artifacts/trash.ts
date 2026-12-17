import type { ArtifactPublicPermission } from '@humanlayer/db/artifact-public-permission'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { isAtArtifactPath } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm'
import { Data, Effect } from 'effect'

import { getTransactionId, requireTaskEditPermission } from '../services/postgres/helpers'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'
import { refuseInSharedFolder } from './shared-folders'

/** Something that was asked for isn't there, so nothing was deleted or restored. */
export class ArtifactsNotFoundError extends Data.TaggedError('ArtifactsNotFoundError')<{ message: string }> {}

/**
 * What takes an artifact out of the trash. Every save spreads this too, because saving to a deleted
 * name restores it. A delete turns off the public link and it stays off, even for a row deleted
 * before deletes did that. An artifact that isn't deleted keeps its sharing.
 */
export const outOfTrash = {
	is_deleted: false,
	share_enabled: sql<boolean>`${artifacts.share_enabled} and not ${artifacts.is_deleted}`,
	public_permission: sql<ArtifactPublicPermission>`case when ${artifacts.is_deleted} then 'off' else ${artifacts.public_permission} end`,
}

/** Deleting, restoring and moving leave the content alone, so the artifact stays where it was in every list. */
export const sameContentTime = { last_updated_at: sql<bigint>`${artifacts.last_updated_at}` }

interface TrashRequest {
	taskId: string
	userId: string
	organizationId: string
}

/**
 * Deletes a task's artifacts and turns off their public links. Fails without changing anything if a
 * path has no artifact, or an ID isn't in the task. Returns the artifacts it deleted, which Undo
 * passes back to {@link restoreArtifacts}. Artifacts picked by ID that are already deleted are left out.
 */
export const deleteArtifacts = Effect.fn('artifacts.delete')(function* (
	tx: PostgresTransaction,
	input: TrashRequest & ({ paths: readonly string[] } | { artifactIds: readonly string[] }),
) {
	yield* requireTaskEditPermission(tx, input)
	const artifactIds =
		'paths' in input ? yield* artifactIdsAtPaths(tx, input) : yield* requireArtifactsInTask(tx, input)

	const deleted = yield* tx.query(
		tx.client
			.update(artifacts)
			.set({ ...sameContentTime, is_deleted: true, share_enabled: false, public_permission: 'off' })
			.where(and(inArray(artifacts.id, artifactIds), eq(artifacts.is_deleted, false)))
			.returning({ id: artifacts.id }),
	)
	return { artifactIds: deleted.map((row) => row.id), transactionId: yield* getTransactionId(tx) }
})

/**
 * Restores the artifacts you name, which Undo takes from {@link deleteArtifacts}. Fails without
 * changing anything if an ID isn't in the task, or a folder that another task shares with this one
 * now has the name. Artifacts that aren't deleted are left alone.
 */
export const restoreArtifacts = Effect.fn('artifacts.restore')(function* (
	tx: PostgresTransaction,
	input: TrashRequest & { artifactIds: readonly string[] },
) {
	const task = yield* requireTaskEditPermission(tx, input)
	const artifactIds = yield* requireArtifactsInTask(tx, input)

	const restored = yield* tx.query(
		tx.client
			.update(artifacts)
			.set({ ...sameContentTime, ...outOfTrash })
			.where(and(inTask(input), inArray(artifacts.id, artifactIds), eq(artifacts.is_deleted, true)))
			.returning({ fileName: artifacts.file_name }),
	)
	yield* refuseInSharedFolder(
		tx,
		task,
		restored.map((row) => row.fileName),
	)
	return { transactionId: yield* getTransactionId(tx) }
})

function inTask({ taskId, organizationId }: TrashRequest): SQL | undefined {
	return and(eq(artifacts.task_id, taskId), eq(artifacts.organization_id, organizationId))
}

function artifactIdsAtPaths(tx: PostgresTransaction, input: TrashRequest & { paths: readonly string[] }) {
	return Effect.gen(function* () {
		const live = yield* tx.query(
			tx.client
				.select({ id: artifacts.id, fileName: artifacts.file_name })
				.from(artifacts)
				.where(and(inTask(input), eq(artifacts.is_deleted, false))),
		)
		const missing = input.paths.filter((path) => !live.some((row) => isAtArtifactPath(row.fileName, path)))
		if (missing.length > 0) {
			return yield* Effect.fail(
				new ArtifactsNotFoundError({ message: `Nothing was deleted. No artifacts at ${missing.join(', ')}.` }),
			)
		}
		return live
			.filter((row) => input.paths.some((path) => isAtArtifactPath(row.fileName, path)))
			.map((row) => row.id)
	})
}

function requireArtifactsInTask(tx: PostgresTransaction, input: TrashRequest & { artifactIds: readonly string[] }) {
	return Effect.gen(function* () {
		const found = yield* tx.query(
			tx.client
				.select({ id: artifacts.id })
				.from(artifacts)
				.where(and(inTask(input), inArray(artifacts.id, [...input.artifactIds]))),
		)
		const ids = new Set(found.map((row) => row.id))
		const missing = input.artifactIds.filter((id) => !ids.has(id))
		if (missing.length > 0) {
			return yield* Effect.fail(
				new ArtifactsNotFoundError({
					message: `Nothing was changed. This task has no artifact ${missing.join(', ')}.`,
				}),
			)
		}
		return [...ids]
	})
}
