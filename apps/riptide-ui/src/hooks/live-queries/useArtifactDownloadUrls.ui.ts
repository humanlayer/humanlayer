import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { QueriesObserver } from '@tanstack/query-core'
import { Effect, Stream } from 'effect'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readQueryClient } from '@/effect-ui/query.ui'

import { artifactDownloadUrlQueryOptions } from './artifact-download-url-query'

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000 // URLs valid for 7 days

// `useArtifactDownloadUrls(taskId)`: prefetches presigned download URLs for all S3 artifacts in a task into the query
// cache, for as long as the Subscription is declared. It emits nothing. Key it on `taskId`:
//   Subscription.make('artifact-download-urls', [taskId ?? null], ([taskId]) => artifactDownloadUrlsStream(taskId))
export const artifactDownloadUrlsStream = (taskId: string | null | undefined): Stream.Stream<never> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const observer = new QueriesObserver(readQueryClient(), [])
				const stop = observer.subscribe(() => undefined)
				return syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
					taskId
						? q
								.from({ artifacts: artifactsMetadataCollection })
								.where(({ artifacts }) => eq(artifacts.task_id, taskId))
								.select(({ artifacts }) => ({
									id: artifacts.id,
									storage_type: artifacts.storage_type,
									last_updated_at: artifacts.last_updated_at,
								}))
						: undefined,
				).pipe(
					Stream.tap((read) =>
						Effect.sync(() => {
							const s3Artifacts = (read.data ?? []).filter((artifact) => artifact.storage_type === 's3')
							observer.setQueries(
								s3Artifacts.map((artifact) => ({
									...artifactDownloadUrlQueryOptions(api.queryClient, artifact),
									staleTime: DOWNLOAD_URL_STALE_TIME_MS,
									retry: false,
								})),
							)
						}),
					),
					Stream.drain,
					Stream.ensuring(Effect.sync(stop)),
				)
			}),
		),
	)
