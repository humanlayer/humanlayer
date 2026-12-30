// Keeps a task folder's shared folders up to date: first which folders are shared with the task, then
// the files of each one, which come from its source task.

import type { ArtifactData } from '@/collections/types'
import { Sentry } from '@/instrument'
import logger from '@/logger'

import type { SharedFolder } from './task-folder/shared-folders'
import type { TaskFolder } from './task-folder/task-folder'

export interface SharedFolderRow {
	readonly id: string
	readonly name: string
	readonly source_task_id: string
	readonly source_path: string
}

/**
 * A collection whose rows are complete once it is ready, and stay so. Anything less would make files
 * disappear from the disk.
 */
export interface CompleteCollection<Row> {
	readonly toArray: readonly Row[]
	/** Calls back at once if the collection is ready. An error that is followed by a good answer doesn't count. */
	onFirstReady(callback: () => void): unknown
	/** Without the option, the library drops every delete of a row that was there before the subscription. */
	subscribeChanges(callback: () => void, options: { includeInitialState: false }): { unsubscribe: () => void }
	cleanup(): Promise<void>
}

interface FollowedCollection {
	/** Resolves once the rows were passed on for the first time. */
	readonly ready: Promise<void>
	stop: () => Promise<void>
}

function follow<Row>(collection: CompleteCollection<Row>, apply: (rows: readonly Row[]) => void): FollowedCollection {
	let subscription: { unsubscribe: () => void } | undefined
	let isStopped = false
	const ready = new Promise<void>((resolve) => {
		collection.onFirstReady(() => {
			if (isStopped) return
			subscription = collection.subscribeChanges(() => apply(collection.toArray), {
				includeInitialState: false,
			})
			apply(collection.toArray)
			resolve()
		})
	})
	return {
		ready,
		stop: async () => {
			isStopped = true
			subscription?.unsubscribe()
			await collection.cleanup()
		},
	}
}

export interface FollowedSharedFolders {
	/** Resolves once the folders and their files were passed on for the first time. Offline, that can take forever. */
	readonly ready: Promise<void>
	stop: () => Promise<void>
}

export function followSharedFolders(options: {
	readonly taskId: string
	readonly folder: TaskFolder
	readonly openFolders: () => CompleteCollection<SharedFolderRow>
	readonly openFiles: (sourceTaskId: string, sourcePath: string) => CompleteCollection<ArtifactData>
	readonly nameOfTask: (taskId: string) => string | undefined
}): FollowedSharedFolders {
	const { taskId, folder, openFolders, openFiles, nameOfTask } = options
	const sources = new Map<string, FollowedCollection>()
	const report = (error: unknown) => {
		logger.error({ err: error, taskId }, 'Task folder: could not follow a shared folder')
		Sentry.captureException(error, { tags: { error_type: 'shared_folder_sync', task_id: taskId } })
	}

	const update = (rows: readonly SharedFolderRow[]): void => {
		// A row never changes, so one with another source is another row.
		const ids = new Set(rows.map((row) => row.id))
		for (const [id, source] of sources) {
			if (ids.has(id)) continue
			sources.delete(id)
			source.stop().catch(report)
		}
		folder
			.setSharedFolders(
				rows.map(
					(row): SharedFolder => ({
						name: row.name,
						sourceTaskId: row.source_task_id,
						sourceTaskName: nameOfTask(row.source_task_id),
						sourcePath: row.source_path,
					}),
				),
			)
			.catch(report)
		for (const { id, name, source_task_id, source_path } of rows) {
			if (sources.has(id)) continue
			sources.set(
				id,
				follow(openFiles(source_task_id, source_path), (files) => {
					folder.shared.setFiles(name, files).catch(report)
				}),
			)
		}
	}

	const folders = follow(openFolders(), update)
	return {
		ready: folders.ready.then(async () => {
			await Promise.all([...sources.values()].map((source) => source.ready))
		}),
		stop: async () => {
			await Promise.all([folders, ...sources.values()].map((followed) => followed.stop()))
			sources.clear()
		},
	}
}
