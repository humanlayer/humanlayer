import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { taskTicketQuery } from './useTaskTicket'

// `useTaskTicket(taskId)` as a Stream of its value (undefined without a task or ticket). Key the Subscription on taskId:
//   Subscription.make('taskTicket', [taskId], ([taskId]) => taskTicketStream(taskId).pipe(Stream.map(toMessage)))
export const taskTicketStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, sync) => taskTicketQuery(q, sync, taskId)).pipe(Stream.map((read) => read.data?.[0]))
