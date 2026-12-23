import { randomUUID } from 'node:crypto'

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { sharedFolders } from '@humanlayer/db/tables/shared-folders'
import { userSettings } from '@humanlayer/db/tables/user-settings'
import { isInSharedFolder } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { and, eq, inArray } from 'drizzle-orm'
import { Data, Effect } from 'effect'

import { getTransactionId, requireTaskEditPermission, requireTaskReadPermission } from '../services/postgres/helpers'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'

/** The path is in a folder that another task shares with this one, so nothing can be saved there. */
export class InSharedFolderError extends Data.TaggedError('InSharedFolderError')<{ message: string }> {}

/** The folder can't be shared this way. The message says why. */
export class FolderNotSharedError extends Data.TaggedError('FolderNotSharedError')<{ message: string }> {}

export class SharedFolderNotFoundError extends Data.TaggedError('SharedFolderNotFoundError')<{ message: string }> {}

interface TaskRef {
	id: string
	organization_id: string
}

interface ShareFolderInput {
	sourceTaskId: string
	/** Already normalized, without a slash at the end. */
	sourcePath: string
	taskId: string
	name: string
	userId: string
	organizationId: string
}

/**
 * Shows a folder of one task in another. The person needs read access to the source and edit access
 * to the receiving task, and nobody gains access: the source checks every reader itself.
 */
export const shareFolder = Effect.fn('folders.share')(function* (tx: PostgresTransaction, input: ShareFolderInput) {
	const { sourceTaskId, sourcePath, taskId, name, userId, organizationId } = input
	const [settings] = yield* tx.query(
		tx.client
			.select({ experiments: userSettings.experiment_flags })
			.from(userSettings)
			.where(and(eq(userSettings.user_id, userId), eq(userSettings.organization_id, organizationId))),
	)
	// Without the experiment, neither the person's app nor their hosts would show the folder.
	if (!settings?.experiments.artifactFoldersEnabled) {
		return yield* refuse(
			'Sharing a folder needs the Artifact folders experiment. Turn it on in Settings > Experiments, or copy the files instead.',
		)
	}
	// This locks the task, so no save can take the name in the meantime.
	const task = yield* requireTaskEditPermission(tx, { taskId, userId, organizationId })
	if (sourceTaskId === taskId) {
		return yield* refuse('A task cannot share a folder with itself.')
	}
	const source = yield* requireTaskReadPermission(tx, { taskId: sourceTaskId, userId, organizationId })

	const sharedWithSource = (yield* listSharedFolders(tx, source)).find((folder) =>
		isInSharedFolder(sourcePath, folder.name),
	)
	if (sharedWithSource) {
		return yield* refuse(
			`${sourcePath} is in ${sharedWithSource.name}, which another task shares with that one. Share ${sharedWithSource.source_path} from task ${sharedWithSource.source_task_id} instead.`,
		)
	}
	const sourceFiles = yield* listFileNames(tx, source)
	if (!sourceFiles.some((fileName) => fileName.startsWith(`${sourcePath}/`))) {
		return yield* refuse(`The source task has no files in ${sourcePath}/.`)
	}

	const taken =
		(yield* listSharedFolders(tx, task)).some((folder) => isInSharedFolder(name, folder.name)) ||
		(yield* listFileNames(tx, task)).some((fileName) => isInSharedFolder(fileName, name))
	if (taken) {
		return yield* refuse(`This task already has something called ${name}. Choose another name.`)
	}
	// A folder that another task shows from this one stays that, even with no files left in it.
	const shownElsewhere = (yield* listFoldersSharedFrom(tx, task)).find((folder) =>
		isInSharedFolder(folder.source_path, name),
	)
	if (shownElsewhere) {
		return yield* refuse(
			`Another task shows ${shownElsewhere.source_path} from this task, so a shared folder cannot go there. Choose another name.`,
		)
	}

	const id = randomUUID()
	yield* tx.query(
		tx.client.insert(sharedFolders).values({
			id,
			organization_id: task.organization_id,
			task_id: task.id,
			name,
			source_task_id: source.id,
			source_path: sourcePath,
			created_by: userId,
		}),
	)
	return { sharedFolderId: id, transactionId: yield* getTransactionId(tx) }
})

/** Stops showing the folder in the task. It needs no access to the source task. */
export const unshareFolder = Effect.fn('folders.unshare')(function* (
	tx: PostgresTransaction,
	input: { taskId: string; name: string; userId: string; organizationId: string },
) {
	const task = yield* requireTaskEditPermission(tx, input)
	// Any spelling that `shareFolder` counts as the same name finds the folder.
	const ids = (yield* listSharedFolders(tx, task))
		.filter((folder) => isInSharedFolder(input.name, folder.name))
		.map((folder) => folder.id)
	if (ids.length === 0) {
		return yield* Effect.fail(
			new SharedFolderNotFoundError({ message: `This task has no shared folder called ${input.name}.` }),
		)
	}
	yield* tx.query(tx.client.delete(sharedFolders).where(and(inTask(task), inArray(sharedFolders.id, ids))))
	return { transactionId: yield* getTransactionId(tx) }
})

/** The folders that other tasks share with this one. Lock the task first, so the list stays true. */
export function listSharedFolders(tx: PostgresTransaction, task: TaskRef) {
	return tx.query(tx.client.select().from(sharedFolders).where(inTask(task)))
}

/** Fails when a path is in a folder that another task shares with this one. */
export const refuseInSharedFolder = Effect.fn('folders.refuse_path')(function* (
	tx: PostgresTransaction,
	task: TaskRef,
	paths: readonly string[],
) {
	for (const folder of yield* listSharedFolders(tx, task)) {
		const path = paths.find((candidate) => isInSharedFolder(candidate, folder.name))
		if (path === undefined) continue
		return yield* Effect.fail(
			new InSharedFolderError({
				message: `${path} is in ${folder.name}, a folder that another task shares with this one. It is read-only here. Change the file in the task it comes from, or use another path.`,
			}),
		)
	}
})

/** The folders of this task that other tasks show. */
function listFoldersSharedFrom(tx: PostgresTransaction, task: TaskRef) {
	const fromTask = and(
		eq(sharedFolders.organization_id, task.organization_id),
		eq(sharedFolders.source_task_id, task.id),
	)
	return tx.query(tx.client.select().from(sharedFolders).where(fromTask))
}

function inTask(task: TaskRef) {
	return and(eq(sharedFolders.organization_id, task.organization_id), eq(sharedFolders.task_id, task.id))
}

const refuse = (message: string) => Effect.fail(new FolderNotSharedError({ message }))

/** The paths of a task's artifacts that aren't deleted. */
function listFileNames(tx: PostgresTransaction, task: TaskRef) {
	return tx
		.query(
			tx.client
				.select({ fileName: artifacts.file_name })
				.from(artifacts)
				.where(
					and(
						eq(artifacts.task_id, task.id),
						eq(artifacts.organization_id, task.organization_id),
						eq(artifacts.is_deleted, false),
					),
				),
		)
		.pipe(Effect.map((rows) => rows.map((row) => row.fileName)))
}
