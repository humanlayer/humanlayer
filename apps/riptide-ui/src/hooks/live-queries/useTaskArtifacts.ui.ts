import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { deletedTaskArtifactsQuery, type TaskArtifact, taskArtifactsQuery } from './useTaskArtifacts'

const NO_ARTIFACTS: TaskArtifact[] = []

// `useTaskArtifacts(taskId)` as a Stream of its array. Key the Subscription on taskId:
//   Subscription.make('taskArtifacts', [taskId], ([taskId]) => taskArtifactsStream(taskId).pipe(Stream.map(toMessage)))
export const taskArtifactsStream = (taskId: string | undefined): Stream.Stream<TaskArtifact[]> =>
	syncLiveQueryStream((q, sync) => taskArtifactsQuery(q, sync, taskId)).pipe(
		Stream.map((read) => read.data ?? NO_ARTIFACTS),
	)

// `useDeletedTaskArtifacts(taskId)` as a Stream of its array.
export const deletedTaskArtifactsStream = (taskId: string | undefined): Stream.Stream<TaskArtifact[]> =>
	syncLiveQueryStream((q, sync) => deletedTaskArtifactsQuery(q, sync, taskId)).pipe(
		Stream.map((read) => read.data ?? NO_ARTIFACTS),
	)
