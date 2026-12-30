import { and, eq, useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'

import { useRiptideApi } from '@/api/client'
import { artifactDownloadUrlQueryOptions } from '@/hooks/artifact-download-url-query'
import { findArtifact } from '@/lib/find-artifact'
import { useSync } from '@/providers/SyncProvider'

/**
 * Gets the S3 presigned URL for a task artifact by filename.
 * A file that was moved is also found by the path it had before.
 */
export function useTaskArtifactUrl(taskId: string | undefined, fileName: string) {
	const { artifactsMetadataCollection } = useSync()
	const { queryClient: api } = useRiptideApi()

	const { data: artifactData } = useLiveQuery(
		(q) =>
			taskId && fileName
				? q
						.from({ artifacts: artifactsMetadataCollection })
						.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
						.select(({ artifacts }) => ({
							id: artifacts.id,
							file_name: artifacts.file_name,
							former_names: artifacts.former_names,
							created_at: artifacts.created_at,
							storage_type: artifacts.storage_type,
							last_updated_at: artifacts.last_updated_at,
						}))
				: undefined,
		[artifactsMetadataCollection, taskId, fileName],
	)

	const artifact = findArtifact(artifactData ?? [], fileName)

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
