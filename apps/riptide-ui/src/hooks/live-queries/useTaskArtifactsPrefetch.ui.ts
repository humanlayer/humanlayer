import { eq, type InitialQueryBuilder } from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export const taskArtifactsPrefetchQuery = (
	q: InitialQueryBuilder,
	{ artifactsCollection }: SyncContextValue,
	taskId: string | null | undefined,
) =>
	taskId
		? q.from({ artifacts: artifactsCollection }).where(({ artifacts }) => eq(artifacts.task_id, taskId))
		: undefined

// `useTaskArtifactsPrefetch(taskId)`: keeps the full-content query subscribed while the Subscription is declared and
// emits nothing. Key the Subscription on taskId:
//   Subscription.make('artifactsPrefetch', [taskId], ([taskId]) => taskArtifactsPrefetchStream(taskId))
export const taskArtifactsPrefetchStream = (taskId: string | null | undefined): Stream.Stream<never> =>
	syncLiveQueryStream((q, sync) => taskArtifactsPrefetchQuery(q, sync, taskId)).pipe(Stream.drain)
