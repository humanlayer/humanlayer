import { and, eq, useLiveQuery } from '@tanstack/react-db'

import { useSync } from '@/components/providers/SyncProvider'

export interface TaskArtifact {
	id: string
	file_name: string
	/** The paths it was moved away from, newest last. */
	former_names?: string[] | null
	created_at?: bigint | null
	/** Where the content lives: `postgres` for text, `s3` for any other file. */
	storage_type: string
	task_id: string | null
	task_slug: string | null
	last_updated_at: bigint | null
	resource_owner_user_id: string | null
	share_key: string | null
	share_enabled: boolean | null
	frontmatter?: unknown
	/** The artifact itself, when this is how it looks in a shared folder: `file_name` is then its path there. */
	sharedFrom?: TaskArtifact
}

/**
 * Get artifacts for a task from the artifacts metadata collection.
 * Excludes tombstoned (deleted) artifacts.
 * Returns artifacts ordered by last_updated_at descending.
 */
export function useTaskArtifacts(taskId: string | undefined): TaskArtifact[] {
	const { artifactsMetadataCollection } = useSync()

	const { data: artifacts } = useLiveQuery(
		(q) => {
			if (!taskId) return undefined
			return q
				.from({ artifacts: artifactsMetadataCollection })
				.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
				.select(({ artifacts }) => ({
					id: artifacts.id,
					file_name: artifacts.file_name,
					former_names: artifacts.former_names,
					created_at: artifacts.created_at,
					storage_type: artifacts.storage_type,
					task_id: artifacts.task_id,
					task_slug: artifacts.task_slug,
					last_updated_at: artifacts.last_updated_at,
					resource_owner_user_id: artifacts.resource_owner_user_id,
					share_key: artifacts.share_key,
					share_enabled: artifacts.share_enabled,
					frontmatter: artifacts.frontmatter,
				}))
				.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
		},
		[artifactsMetadataCollection, taskId],
	)

	return artifacts ?? []
}

/**
 * Get deleted (tombstoned) artifacts for a task.
 * Returns artifacts ordered by last_updated_at descending.
 */
export function useDeletedTaskArtifacts(taskId: string | undefined): TaskArtifact[] {
	const { artifactsMetadataCollection } = useSync()

	const { data: artifacts } = useLiveQuery(
		(q) => {
			if (!taskId) return undefined
			return q
				.from({ artifacts: artifactsMetadataCollection })
				.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, true)))
				.select(({ artifacts }) => ({
					id: artifacts.id,
					file_name: artifacts.file_name,
					former_names: artifacts.former_names,
					created_at: artifacts.created_at,
					storage_type: artifacts.storage_type,
					task_id: artifacts.task_id,
					task_slug: artifacts.task_slug,
					last_updated_at: artifacts.last_updated_at,
					resource_owner_user_id: artifacts.resource_owner_user_id,
					share_key: artifacts.share_key,
					share_enabled: artifacts.share_enabled,
				}))
				.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
		},
		[artifactsMetadataCollection, taskId],
	)

	return artifacts ?? []
}
