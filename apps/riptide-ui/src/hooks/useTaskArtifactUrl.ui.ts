import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { getTaskArtifactScope, type TaskArtifactReference } from '@/lib/task-artifact-path'

import { taskIdFromRouteParamsStream } from './useTaskIdFromRouteParams.ui'

export function normalizeWhitespace(str: string): string {
	// macOS screenshot filenames use U+202F (narrow no-break space) instead of regular space.
	return str.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
}

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

const artifactRowsStream = (
	scopeColumn: 'task_slug' | 'task_id' | undefined,
	scopeValue: string | undefined,
	fileName: string,
) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) => {
		if (!fileName || !scopeColumn || !scopeValue) {
			return undefined
		}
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
				storage_type: artifacts.storage_type,
				last_updated_at: artifacts.last_updated_at,
			}))
	})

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

// `useTaskArtifactUrl(reference)` as a Stream of its value (Model field: `opaque<TaskArtifactUrl>()`, initial `noTaskArtifactUrl`).
// Gets the S3 presigned URL for a task artifact, including artifacts of other tasks. Draft tasks can share a slug, so the
// route task wins among slug matches. Key the Subscription on the reference's three fields:
//   Subscription.make('task-artifact-url', [fileName, taskSlug ?? null, taskId ?? null], ([fileName, taskSlug, taskId]) =>
//     taskArtifactUrlStream({ fileName, taskSlug: taskSlug ?? undefined, taskId: taskId ?? undefined }).pipe(Stream.map(toMessage)))
export const taskArtifactUrlStream = (reference: TaskArtifactReference): Stream.Stream<TaskArtifactUrl> =>
	taskIdFromRouteParamsStream().pipe(
		Stream.switchMap((routeTaskId) => {
			const { fileName } = reference
			const scope = getTaskArtifactScope(reference, routeTaskId)
			const normalizedFileName = normalizeWhitespace(fileName)
			return artifactRowsStream(scope?.column, scope?.value, fileName).pipe(
				Stream.map((read) => {
					const matchingArtifacts = read.data?.filter(
						(a) => normalizeWhitespace(a.file_name) === normalizedFileName,
					)
					return matchingArtifacts?.find((a) => a.task_id === routeTaskId) ?? matchingArtifacts?.[0]
				}),
				Stream.changesWith(sameArtifact),
			)
		}),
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
