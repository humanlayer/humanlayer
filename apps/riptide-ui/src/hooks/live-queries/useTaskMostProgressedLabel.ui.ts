import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import {
	deriveMostProgressedLabel,
	type TaskMostProgressedLabelResult,
	taskMostProgressedLabelQuery,
} from './useTaskMostProgressedLabel'

// `useTaskMostProgressedLabel(taskId)` as a Stream of its value. Key the Subscription on taskId:
//   Subscription.make('taskLabel', [taskId], ([taskId]) => taskMostProgressedLabelStream(taskId).pipe(Stream.map(toMessage)))
export const taskMostProgressedLabelStream = (
	taskId: string | undefined,
): Stream.Stream<TaskMostProgressedLabelResult> =>
	syncLiveQueryStream((q, sync) => taskMostProgressedLabelQuery(q, sync, taskId)).pipe(
		Stream.map((read) => ({ label: deriveMostProgressedLabel(read.data), isReady: read.isReady })),
	)
