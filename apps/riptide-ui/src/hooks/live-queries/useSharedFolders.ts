import type { Task } from '@humanlayer/db/tables/tasks'
import { and, eq, inArray, useLiveQuery } from '@tanstack/react-db'
import { useMemo } from 'react'

import { useSync } from '@/components/providers/SyncProvider'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useBrowserAuth } from '@/hooks/use-browser-auth'
import { artifactsInSharedFolder } from '@/lib/shared-folders'
import { taskPermission } from '@/lib/task-permission'

/** A folder of another task that shows up, read-only, in this one. */
export type SharedFolder = {
	/** The share, not the folder. */
	id: string
	/** The task it shows up in. */
	taskId: string
	/** What it is called there. */
	name: string
	sourceTaskId: string
	/** The folder in the source task, without a slash at the end. */
	sourcePath: string
	/** The task it comes from, or null when you can't open that task or the app doesn't know yet. */
	sourceTask: Task | null
	/** True once it is known that you can't open the source task. */
	isUnreadable: boolean
	/** Its artifacts as this task names them, with the original as `sharedFrom`. Empty if you can't open the source task. */
	artifacts: TaskArtifact[]
}

/**
 * The folders that other tasks share with a task, or none while the artifact folders experiment is off.
 * Nobody gains access by a share: the files of a source task you can't open are left out here, even if this
 * device has synced their names.
 */
export function useSharedFolders(taskId: string | undefined): SharedFolder[] {
	return useSharedFoldersState(taskId).folders
}

/**
 * {@link useSharedFolders}, and whether they are known yet. Until they are, a path into one of them may
 * still turn up, so it isn't missing.
 */
export function useSharedFoldersState(ofTaskId: string | undefined): { folders: SharedFolder[]; isReady: boolean } {
	const enabled = useSettingsStore((state) => state.artifactFoldersEnabled)
	const taskId = enabled ? ofTaskId : undefined
	const {
		sharedFoldersCollection,
		tasksCollection,
		artifactsMetadataCollection,
		taskOrganizationAclsCollection,
		taskUserAclsCollection,
	} = useSync()
	const { user } = useBrowserAuth()
	const userId = user?.id

	const {
		data: shares,
		isReady: sharesLoaded,
		isError: sharesFailed,
	} = useLiveQuery(
		(q) =>
			taskId
				? q
						.from({ shares: sharedFoldersCollection })
						.where(({ shares }) => eq(shares.task_id, taskId))
						.orderBy(({ shares }) => shares.name)
				: undefined,
		[sharedFoldersCollection, taskId],
	)
	// A server from before shared folders has none, and never will.
	const sharesReady = sharesLoaded || sharesFailed
	// A string, so that a new array with the same tasks doesn't start the queries again.
	const sourceIds = [...new Set((shares ?? []).map((share) => share.source_task_id))].sort().join(',')

	const tasks = useLiveQuery(
		(q) =>
			sourceIds
				? q.from({ tasks: tasksCollection }).where(({ tasks }) => inArray(tasks.id, sourceIds.split(',')))
				: undefined,
		[tasksCollection, sourceIds],
	)
	const organizationAcls = useLiveQuery(
		(q) =>
			sourceIds
				? q
						.from({ acls: taskOrganizationAclsCollection })
						.where(({ acls }) => inArray(acls.task_id, sourceIds.split(',')))
				: undefined,
		[taskOrganizationAclsCollection, sourceIds],
	)
	const userAcls = useLiveQuery(
		(q) =>
			sourceIds
				? q
						.from({ acls: taskUserAclsCollection })
						.where(({ acls }) => inArray(acls.task_id, sourceIds.split(',')))
				: undefined,
		[taskUserAclsCollection, sourceIds],
	)
	const readable = (tasks.data ?? []).filter(
		(task) => taskPermission(task, userId, organizationAcls.data ?? [], userAcls.data ?? []) !== null,
	)
	const readableIds = readable
		.map((task) => task.id)
		.sort()
		.join(',')

	const { data: artifacts, isReady: artifactsReady } = useLiveQuery(
		(q) =>
			readableIds
				? q
						.from({ artifacts: artifactsMetadataCollection })
						.where(({ artifacts }) =>
							and(inArray(artifacts.task_id, readableIds.split(',')), eq(artifacts.is_deleted, false)),
						)
						.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
				: undefined,
		[artifactsMetadataCollection, readableIds],
	)

	const isKnown = tasks.isReady && organizationAcls.isReady && userAcls.isReady
	const isReady = !taskId || (sharesReady && (!sourceIds || (isKnown && (!readableIds || artifactsReady))))
	const folders = useMemo(
		() =>
			(shares ?? []).map((share): SharedFolder => {
				const sourceTask = readable.find((task) => task.id === share.source_task_id) ?? null
				const folder = { name: share.name, sourcePath: share.source_path }
				const inSourceTask = (artifacts ?? []).filter((artifact) => artifact.task_id === sourceTask?.id)
				return {
					...folder,
					id: share.id,
					taskId: share.task_id,
					sourceTaskId: share.source_task_id,
					sourceTask,
					isUnreadable: isKnown && !sourceTask,
					artifacts: sourceTask ? artifactsInSharedFolder(folder, inSourceTask) : [],
				}
			}),
		[shares, tasks.data, readableIds, artifacts, isKnown],
	)
	return { folders, isReady }
}
