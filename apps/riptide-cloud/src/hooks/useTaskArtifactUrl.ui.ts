import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { artifactDownloadUrlQueryOptions } from '@/hooks/artifact-download-url-query'

export function normalizeWhitespace(str: string): string {
	// macOS screenshot filenames use U+202F (narrow no-break space) instead of regular space.
	// Regex matches: U+2000-U+200A (various width spaces), U+202F, U+205F, U+3000 (ideographic space).
	return str.replace(/[  -   　]/g, ' ')
}

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

const artifactRowsStream = (taskId: string | undefined, fileName: string) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		taskId && fileName
			? q
					.from({ artifacts: artifactsMetadataCollection })
					.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
					.select(({ artifacts }) => ({
						id: artifacts.id,
						file_name: artifacts.file_name,
						storage_type: artifacts.storage_type,
						last_updated_at: artifacts.last_updated_at,
					}))
			: undefined,
	)

type ArtifactRows = NonNullable<Stream.Success<ReturnType<typeof artifactRowsStream>>['data']>
export type TaskArtifactMetadata = ArtifactRows[number]

export interface TaskArtifactUrl {
	readonly artifact: TaskArtifactMetadata | undefined
	readonly url: string | undefined
	readonly error: Error | null
	readonly isLoading: boolean
}

// What the hook returns before the first read arrives.
export const noTaskArtifactUrl: TaskArtifactUrl = { artifact: undefined, url: undefined, error: null, isLoading: false }

const sameArtifact = (left: TaskArtifactMetadata | undefined, right: TaskArtifactMetadata | undefined) =>
	left?.id === right?.id &&
	left?.storage_type === right?.storage_type &&
	left?.last_updated_at === right?.last_updated_at

// `useTaskArtifactUrl(taskId, fileName)` as a Stream of its value (Model field: `opaque<TaskArtifactUrl>()`, initial `noTaskArtifactUrl`).
// Gets the S3 presigned URL for a task artifact by filename, with Unicode whitespace normalised for macOS screenshot names.
// Key the Subscription on both inputs:
//   Subscription.make('task-artifact-url', [taskId ?? null, fileName], ([taskId, fileName]) =>
//     taskArtifactUrlStream(taskId ?? undefined, fileName).pipe(Stream.map(toMessage)))
export const taskArtifactUrlStream = (taskId: string | undefined, fileName: string): Stream.Stream<TaskArtifactUrl> => {
	const normalizedFileName = normalizeWhitespace(fileName)
	return artifactRowsStream(taskId, fileName).pipe(
		Stream.map((read) => read.data?.find((a) => normalizeWhitespace(a.file_name) === normalizedFileName)),
		Stream.changesWith(sameArtifact),
		Stream.switchMap((artifact) =>
			apiQueryStream((api) => ({
				...artifactDownloadUrlQueryOptions(api.queryClient, artifact),
				enabled: !!artifact?.id && artifact?.storage_type === 's3',
				staleTime: DOWNLOAD_URL_STALE_TIME_MS,
				retry: false,
			})).pipe(
				Stream.map(
					(query): TaskArtifactUrl => ({
						artifact,
						url: query.data?.downloadUrl,
						error: query.error,
						isLoading: artifact?.storage_type === 's3' && query.isLoading,
					}),
				),
			),
		),
	)
}
