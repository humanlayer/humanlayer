import { eq, type InitialQueryBuilder } from '@tanstack/db'
import { Stream } from 'effect'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

export const taskTicketQuery = (
	q: InitialQueryBuilder,
	{ tasksCollection }: SyncContextValue,
	taskId: string | null | undefined,
) =>
	taskId
		? q
				.from({ tasks: tasksCollection })
				.where(({ tasks }) => eq(tasks.id, taskId))
				.select(({ tasks }) => ({ ticket_id: tasks.ticket_id, ticket_url: tasks.ticket_url }))
		: undefined

// `useTaskTicket(taskId)` as a Stream of its value (undefined without a task or ticket). Key the Subscription on taskId:
//   Subscription.make('taskTicket', [taskId], ([taskId]) => taskTicketStream(taskId).pipe(Stream.map(toMessage)))
export const taskTicketStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, sync) => taskTicketQuery(q, sync, taskId)).pipe(Stream.map((read) => read.data?.[0]))
