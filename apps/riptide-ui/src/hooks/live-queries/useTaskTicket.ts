import type { InitialQueryBuilder } from '@tanstack/db'
import { eq, useLiveQuery } from '@tanstack/react-db'

import { type SyncContextValue, useSync } from '@/components/providers/SyncProvider'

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

/** Ticket id/url of a task, for ticket badges. Returns undefined when there is no task or no ticket. */
export function useTaskTicket(taskId: string | null | undefined) {
	const sync = useSync()
	const { tasksCollection } = sync

	const { data } = useLiveQuery((q) => taskTicketQuery(q, sync, taskId), [tasksCollection, taskId])

	return data?.[0]
}
