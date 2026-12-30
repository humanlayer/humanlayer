import { and, eq, useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'

import { useSync } from '@/components/providers/SyncProvider'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { useSharedFolders } from '@/hooks/live-queries/useSharedFolders'
import { useTaskIdFromRouteParams } from '@/hooks/useTaskIdFromRouteParams'
import { artifactFinder } from '@/lib/find-artifact'
import { getTaskArtifactScope, type TaskArtifactReference, type TaskArtifactScope } from '@/lib/task-artifact-path'
import { useRiptideApi } from '@/orpc/client'

/**
 * Gets the S3 presigned URL for a task artifact, including artifacts of other tasks.
 * Draft tasks can share a slug, so the route task wins among slug matches.
 * A file that was moved is also found by the path it had before, and one in a folder that
 * another task shares by its path in this task.
 */
export function useTaskArtifactUrl(reference: TaskArtifactReference) {
	const { artifactsMetadataCollection } = useSync()
	const { queryClient: api } = useRiptideApi()
	const routeTaskId = useTaskIdFromRouteParams()

	const { fileName } = reference
	const scope = getTaskArtifactScope(reference, routeTaskId)
	const scopeColumn = scope?.column
	const scopeValue = scope?.value

	const { data: artifactData, isReady } = useLiveQuery(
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
	const ownArtifact = matchingArtifacts.find((a) => a.task_id === routeTaskId) ?? matchingArtifacts[0]
	// A file in a shared folder has a folder in its path, so most lookups need no second look.
	const mayBeShared = isReady && !ownArtifact && fileName.includes('/')
	const sharedArtifact = useSharedFolderArtifact(mayBeShared ? scope : null, fileName, routeTaskId)
	const artifact = ownArtifact ?? sharedArtifact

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

/** The source task's artifact that a path in one of the task's shared folders stands for. */
function useSharedFolderArtifact(scope: TaskArtifactScope | null, fileName: string, routeTaskId: string | undefined) {
	const { tasksCollection } = useSync()
	const slug = scope?.column === 'task_slug' ? scope.value : undefined
	const { data: tasksWithSlug } = useLiveQuery(
		(q) => (slug ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.slug, slug)) : undefined),
		[tasksCollection, slug],
	)
	const taskWithSlug = tasksWithSlug?.find((task) => task.id === routeTaskId) ?? tasksWithSlug?.[0]
	const sharedFolders = useSharedFolders(scope?.column === 'task_id' ? scope.value : taskWithSlug?.id)
	const [found] = artifactFinder(sharedFolders.flatMap((folder) => folder.artifacts))(fileName)
	return found?.sharedFrom
}
