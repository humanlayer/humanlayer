import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { deriveTaskStatuses, type TaskStatuses, taskStatusesQuery } from './useTaskStatuses'

// `useTaskStatuses(taskId)` as a Stream of its value. Key the Subscription on taskId:
//   Subscription.make('taskStatuses', [taskId], ([taskId]) => taskStatusesStream(taskId).pipe(Stream.map(toMessage)))
export const taskStatusesStream = (taskId: string | undefined): Stream.Stream<TaskStatuses> =>
	syncLiveQueryStream((q, sync) => taskStatusesQuery(q, sync, taskId)).pipe(
		Stream.map((read) => ({ ...deriveTaskStatuses(read.data), isReady: read.isReady })),
	)
