import { and, eq, inArray } from '@tanstack/db'
import { Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'

const pendingMessagesStream = (sessionId: string | undefined) =>
	syncLiveQueryStream((q, { queuedMessagesCollection }) =>
		sessionId
			? q
					.from({ msgs: queuedMessagesCollection })
					.where(({ msgs }) => and(eq(msgs.session_id, sessionId), eq(msgs.status, 'pending')))
					.orderBy(({ msgs }) => msgs.created_at, 'asc')
			: undefined,
	)

type PendingMessage = NonNullable<Stream.Success<ReturnType<typeof pendingMessagesStream>>['data']>[number]

const deliveredEventsStream = (sessionId: string | undefined, pendingIds: string[]) =>
	syncLiveQueryStream((q, { eventsCollection }) =>
		sessionId && pendingIds.length > 0
			? q
					.from({ events: eventsCollection })
					.where(({ events }) => and(eq(events.session_id, sessionId), inArray(events.id, pendingIds)))
					.select(({ events }) => ({ id: events.id }))
			: undefined,
	)

export interface SessionQueuedMessages {
	readonly messages: ReadonlyArray<PendingMessage>
	readonly count: number
}

// `useSessionQueuedMessages(sessionId)` as a Stream of `{ messages, count }` (schema: `opaque<SessionQueuedMessages>()`).
// Key the Subscription on the id: Subscription.make('queued', [sessionId], ([sessionId]) =>
//   sessionQueuedMessagesStream(sessionId ?? undefined).pipe(Stream.map(toMessage)))
// A message whose conversation event already synced is left out, as the hook did.
export const sessionQueuedMessagesStream = (sessionId: string | undefined): Stream.Stream<SessionQueuedMessages> => {
	const deliveredIds = pendingMessagesStream(sessionId).pipe(
		Stream.map((read) => (read.data ?? []).map((message) => message.id)),
		Stream.changesWith((left, right) => left.join(',') === right.join(',')),
		Stream.switchMap((pendingIds) =>
			deliveredEventsStream(sessionId, pendingIds).pipe(
				Stream.map((read) => new Set((read.data ?? []).map((event) => event.id))),
			),
		),
	)
	return Stream.zipLatestAll(pendingMessagesStream(sessionId), deliveredIds).pipe(
		Stream.map(([read, delivered]) => {
			const messages = (read.data ?? []).filter((message) => !delivered.has(message.id))
			return { messages, count: messages.length }
		}),
	)
}
