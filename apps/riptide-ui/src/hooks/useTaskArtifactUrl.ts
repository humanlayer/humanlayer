import { and, eq, useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'

import { useSync } from '@/components/providers/SyncProvider'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { useTaskIdFromRouteParams } from '@/hooks/useTaskIdFromRouteParams'
import { artifactFinder } from '@/lib/find-artifact'
import { getTaskArtifactScope, type TaskArtifactReference } from '@/lib/task-artifact-path'
import { useRiptideApi } from '@/orpc/client'

/**
 * Gets the S3 presigned URL for a task artifact, including artifacts of other tasks.
 * Draft tasks can share a slug, so the route task wins among slug matches.
 * A file that was moved is also found by the path it had before.
 */
export function useTaskArtifactUrl(reference: TaskArtifactReference) {
	const { artifactsMetadataCollection } = useSync()
	const { queryClient: api } = useRiptideApi()
	const routeTaskId = useTaskIdFromRouteParams()

	const { fileName } = reference
	const scope = getTaskArtifactScope(reference, routeTaskId)
	const scopeColumn = scope?.column
	const scopeValue = scope?.value

	const { data: artifactData } = useLiveQuery(
		(q) => {
			if (!fileName || !scopeColumn || !scopeValue) return undefined
			return q
				.from({ artifacts: artifactsMetadataCollection })
				.where(({ artifacts }) =>
					and(
						eq(scopeColumn === 'task_slug' ? artifacts.task_slug : artifacts.task_id, scopeValue),
						eq(artifacts.is_deleted, false),
					),
				)
				.select(({ artifacts }) => ({
					id: artifacts.id,
					task_id: artifacts.task_id,
					task_slug: artifacts.task_slug,
					file_name: artifacts.file_name,
					former_names: artifacts.former_names,
					created_at: artifacts.created_at,
					storage_type: artifacts.storage_type,
					last_updated_at: artifacts.last_updated_at,
				}))
		},
		[artifactsMetadataCollection, scopeColumn, scopeValue, fileName],
	)

	const matchingArtifacts = artifactFinder(artifactData ?? [])(fileName)
	const artifact = matchingArtifacts.find((a) => a.task_id === routeTaskId) ?? matchingArtifacts[0]

	const {
		data: downloadUrl,
		isLoading: isUrlLoading,
		error: urlError,
	} = useQuery({
		...artifactDownloadUrlQueryOptions(api, artifact),
		enabled: !!artifact?.id && artifact?.storage_type === 's3',
		staleTime: 4 * 60 * 60 * 1000,
		retry: false,
	})

	return {
		artifact,
		url: downloadUrl?.downloadUrl,
		error: urlError,
		isLoading: artifact?.storage_type === 's3' && isUrlLoading,
	}
}
