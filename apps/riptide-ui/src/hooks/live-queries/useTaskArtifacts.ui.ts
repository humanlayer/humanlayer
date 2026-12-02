import type { InitialQueryBuilder } from '@tanstack/db'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export interface TaskArtifact {
	id: string
	file_name: string
	task_id: string | null
	task_slug: string | null
	last_updated_at: bigint | null
	resource_owner_user_id: string | null
	share_key: string | null
	share_enabled: boolean | null
	frontmatter?: unknown
}

export const taskArtifactsQuery = (
	q: InitialQueryBuilder,
	{ artifactsMetadataCollection }: SyncContextValue,
	taskId: string | undefined,
) => {
	if (!taskId) return undefined
	return q
		.from({ artifacts: artifactsMetadataCollection })
		.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
		.select(({ artifacts }) => ({
			id: artifacts.id,
			file_name: artifacts.file_name,
			task_id: artifacts.task_id,
			task_slug: artifacts.task_slug,
			last_updated_at: artifacts.last_updated_at,
			resource_owner_user_id: artifacts.resource_owner_user_id,
			share_key: artifacts.share_key,
			share_enabled: artifacts.share_enabled,
			frontmatter: artifacts.frontmatter,
		}))
		.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
}

export const deletedTaskArtifactsQuery = (
	q: InitialQueryBuilder,
	{ artifactsMetadataCollection }: SyncContextValue,
	taskId: string | undefined,
) => {
	if (!taskId) return undefined
	return q
		.from({ artifacts: artifactsMetadataCollection })
		.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, true)))
		.select(({ artifacts }) => ({
			id: artifacts.id,
			file_name: artifacts.file_name,
			task_id: artifacts.task_id,
			task_slug: artifacts.task_slug,
			last_updated_at: artifacts.last_updated_at,
			resource_owner_user_id: artifacts.resource_owner_user_id,
			share_key: artifacts.share_key,
			share_enabled: artifacts.share_enabled,
		}))
		.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
}

const NO_ARTIFACTS: TaskArtifact[] = []

// `useTaskArtifacts(taskId)` as a Stream of its array. Key the Subscription on taskId:
//   Subscription.make('taskArtifacts', [taskId], ([taskId]) => taskArtifactsStream(taskId).pipe(Stream.map(toMessage)))
export const taskArtifactsStream = (taskId: string | undefined): Stream.Stream<TaskArtifact[]> =>
	syncLiveQueryStream((q, sync) => taskArtifactsQuery(q, sync, taskId)).pipe(
		Stream.map((read) => read.data ?? NO_ARTIFACTS),
	)

// `useDeletedTaskArtifacts(taskId)` as a Stream of its array.
export const deletedTaskArtifactsStream = (taskId: string | undefined): Stream.Stream<TaskArtifact[]> =>
	syncLiveQueryStream((q, sync) => deletedTaskArtifactsQuery(q, sync, taskId)).pipe(
		Stream.map((read) => read.data ?? NO_ARTIFACTS),
	)
