import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { taskArtifactsPrefetchQuery } from './useTaskArtifactsPrefetch'

// `useTaskArtifactsPrefetch(taskId)`: keeps the full-content query subscribed while the Subscription is declared and
// emits nothing. Key the Subscription on taskId:
//   Subscription.make('artifactsPrefetch', [taskId], ([taskId]) => taskArtifactsPrefetchStream(taskId))
export const taskArtifactsPrefetchStream = (taskId: string | null | undefined): Stream.Stream<never> =>
	syncLiveQueryStream((q, sync) => taskArtifactsPrefetchQuery(q, sync, taskId)).pipe(Stream.drain)
