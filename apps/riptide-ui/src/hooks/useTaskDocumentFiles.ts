import { and, eq, useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'

import { useSync } from '@/components/providers/SyncProvider'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { useSharedFoldersState } from '@/hooks/live-queries/useSharedFolders'
import { documentPath, findDocumentFile, type TaskDocument } from '@/lib/document-files'
import { useRiptideApi } from '@/orpc/client'

/** What a document needs to know about a file it names. */
export interface DocumentArtifact {
	id: string
	task_id: string | null
	file_name: string
	former_names?: readonly string[] | null
	created_at?: bigint | null
	storage_type: string
	last_updated_at: bigint | null
}

/** What a path in a document stands for. */
export type DocumentFile =
	| { kind: 'url' }
	| { kind: 'host' }
	/** `artifact` is undefined when the task has no such file, or while its files are still loading. */
	| { kind: 'task'; artifact: DocumentArtifact | undefined }

/**
 * Finds the files that a task's Markdown document names, by the rules in `documentPath`. `documentId` is the
 * document's artifact ID: its task and path come from there, so a document from a shared folder reads paths
 * in the task it comes from.
 */
export function useTaskDocumentFiles(documentId: string | undefined) {
	const { artifactsMetadataCollection } = useSync()
	const { data: rows, isReady: documentReady } = useLiveQuery(
		(q) =>
			documentId
				? q
						.from({ artifacts: artifactsMetadataCollection })
						.where(({ artifacts }) => eq(artifacts.id, documentId))
				: undefined,
		[artifactsMetadataCollection, documentId],
	)
	const row = rows?.[0]
	const taskId = row?.task_id ?? undefined
	const document: TaskDocument | null =
		row && taskId
			? { taskId, taskSlug: row.task_slug, fileName: row.file_name, formerNames: row.former_names }
			: null

	const { data: own, isReady: filesReady } = useLiveQuery(
		(q) =>
			taskId
				? q
						.from({ artifacts: artifactsMetadataCollection })
						.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
						.select(({ artifacts }) => ({
							id: artifacts.id,
							task_id: artifacts.task_id,
							file_name: artifacts.file_name,
							former_names: artifacts.former_names,
							created_at: artifacts.created_at,
							storage_type: artifacts.storage_type,
							last_updated_at: artifacts.last_updated_at,
						}))
				: undefined,
		[artifactsMetadataCollection, taskId],
	)
	// Only folders of tasks the reader can open have artifacts here.
	const sharedFolders = useSharedFoldersState(taskId)
	const shared = sharedFolders.folders.flatMap((folder) => folder.artifacts)

	const find = (path: string): DocumentFile => {
		if (!document) return { kind: 'task', artifact: undefined }
		const target = documentPath(path, document)
		if (target.kind !== 'task') return target
		const artifact = findDocumentFile<DocumentArtifact>(target, document, {
			own: own ?? [],
			shared,
			// A path into another task is rare, so its files are read when it comes up.
			ofTask: (scope) =>
				artifactsMetadataCollection.toArray.filter(
					(artifact) =>
						!artifact.is_deleted &&
						(scope.taskId ? artifact.task_id === scope.taskId : artifact.task_slug === scope.taskSlug),
				),
		})
		return { kind: 'task', artifact }
	}

	return { find, isReady: documentReady && (!taskId || (filesReady && sharedFolders.isReady)) }
}

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

/** An image in a task's document, with the download URL of the artifact it names. */
export function useTaskDocumentImage(documentId: string | undefined, src: string) {
	const { queryClient: api } = useRiptideApi()
	const files = useTaskDocumentFiles(documentId)
	const file = files.find(src)
	const artifact = file.kind === 'task' ? file.artifact : undefined
	const inS3 = artifact?.storage_type === 's3'
	const download = useQuery({
		...artifactDownloadUrlQueryOptions(api, artifact),
		enabled: inS3,
		staleTime: DOWNLOAD_URL_STALE_TIME_MS,
		retry: false,
	})
	return {
		kind: file.kind,
		artifact,
		url: download.data?.downloadUrl,
		/** True until it is known whether the task has the file and, if it has, where to load it from. */
		isLoading: (file.kind === 'task' && !artifact && !files.isReady) || (inS3 && download.isLoading),
		isError: download.isError,
	}
}
