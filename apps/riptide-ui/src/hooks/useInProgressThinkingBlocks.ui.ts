import { eq } from '@tanstack/db'
import type { Stream } from 'effect'

import type { RiptideStreamDB } from '@/collections/stream'
import { liveQueryStream } from '@/effect-ui/live-query.ui'

// `useInProgressThinkingBlocks(sessionId, db, savedEventIds)` as a live query plus a filter. The query depends on
// `sessionId` and `db`; the filter depends on `savedEventIds`, so a change of the saved ids does not restart the query.
//   Subscription.make('thinking-blocks', [sessionId], ([sessionId]) =>
//     inProgressThinkingBlocksStream(sessionId, db).pipe(Stream.map((read) => ChangedThinkingBlocks({ read }))))
// Key it on every other thing `db` stands for (the stream db is per session). Then, wherever the hook's `data` was used:
//   unsavedThinkingBlockStarts(model.read.data ?? [], savedEventIds)
export const inProgressThinkingBlocksStream = (sessionId: string, db: RiptideStreamDB) =>
	liveQueryStream((q) =>
		q
			.from({ start: db.collections.thinkingBlockStarts })
			.where(({ start }) => eq(start.session_id, sessionId))
			.orderBy(({ start }) => start.message_seq, 'asc')
			.orderBy(({ start }) => start.block_seq, 'asc'),
	)

type ThinkingBlockStartsRead = Stream.Success<ReturnType<typeof inProgressThinkingBlocksStream>>

export const unsavedThinkingBlockStarts = (
	data: NonNullable<ThinkingBlockStartsRead['data']>,
	savedEventIds: ReadonlySet<string>,
) => data.filter((start) => !savedEventIds.has(start.conversation_event_id))
