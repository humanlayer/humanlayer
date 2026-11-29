import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { deriveTaskNextStep, type TaskHasNextStepResult, taskHasNextStepQuery } from './useTaskHasNextStep'

// `useTaskHasNextStep(taskId)` as a Stream of its value. Key the Subscription on taskId:
//   Subscription.make('taskNextStep', [taskId], ([taskId]) => taskHasNextStepStream(taskId).pipe(Stream.map(toMessage)))
export const taskHasNextStepStream = (taskId: string | undefined): Stream.Stream<TaskHasNextStepResult> =>
	syncLiveQueryStream((q, sync) => taskHasNextStepQuery(q, sync, taskId)).pipe(
		Stream.map((read) => ({ ...deriveTaskNextStep(read.data), isReady: read.isReady })),
	)
