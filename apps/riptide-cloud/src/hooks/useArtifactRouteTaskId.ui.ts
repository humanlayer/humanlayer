import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { pathParamStream } from '@/effect-ui/router.ui'

export interface ArtifactRouteTaskId {
	readonly taskId: string | undefined
	readonly isLoading: boolean
}

// What the hook returns before the first read arrives.
export const noArtifactRouteTaskId: ArtifactRouteTaskId = { taskId: undefined, isLoading: false }

// `useArtifactRouteTaskId()` as a Stream of its value (Model field: `opaque<ArtifactRouteTaskId>()`, initial `noArtifactRouteTaskId`):
//   Subscription.make('artifactRouteTaskId', artifactRouteTaskIdStream().pipe(Stream.map(toMessage)))
// Gets the task_id from the current route's artifact. Only works on /artifacts/:artifactId routes.
export const artifactRouteTaskIdStream = (): Stream.Stream<ArtifactRouteTaskId> =>
	pathParamStream('artifactId').pipe(
		Stream.switchMap((artifactId) =>
			syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
				artifactId
					? q
							.from({ artifacts: artifactsMetadataCollection })
							.where(({ artifacts }) => eq(artifacts.id, artifactId))
							.select(({ artifacts }) => ({
								task_id: artifacts.task_id,
							}))
					: undefined,
			).pipe(
				Stream.map(
					(read): ArtifactRouteTaskId => ({
						taskId: read.data?.[0]?.task_id ?? undefined,
						isLoading: read.isLoading && !!artifactId,
					}),
				),
			),
		),
		Stream.changesWith((left, right) => left.taskId === right.taskId && left.isLoading === right.isLoading),
	)
