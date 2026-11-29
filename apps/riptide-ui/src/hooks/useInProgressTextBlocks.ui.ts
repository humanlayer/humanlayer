import { eq } from '@tanstack/db'
import type { Stream } from 'effect'

import type { RiptideStreamDB } from '@/collections/stream'
import { liveQueryStream } from '@/effect-ui/live-query.ui'

// `useInProgressTextBlocks(sessionId, db, savedEventIds)` as a live query plus a filter. The query depends on
// `sessionId` and `db`; the filter depends on `savedEventIds`, so a change of the saved ids does not restart the query.
//   Subscription.make('text-blocks', [sessionId], ([sessionId]) =>
//     inProgressTextBlocksStream(sessionId, db).pipe(Stream.map((read) => ChangedTextBlocks({ read }))))
// Key it on every other thing `db` stands for (the stream db is per session). Then, wherever the hook's `data` was used:
//   unsavedTextBlockStarts(model.read.data ?? [], savedEventIds)
export const inProgressTextBlocksStream = (sessionId: string, db: RiptideStreamDB) =>
	liveQueryStream((q) =>
		q
			.from({ start: db.collections.textBlockStarts })
			.where(({ start }) => eq(start.session_id, sessionId))
			.orderBy(({ start }) => start.message_seq, 'asc')
			.orderBy(({ start }) => start.block_seq, 'asc'),
	)

type TextBlockStartsRead = Stream.Success<ReturnType<typeof inProgressTextBlocksStream>>

export const unsavedTextBlockStarts = (
	data: NonNullable<TextBlockStartsRead['data']>,
	savedEventIds: ReadonlySet<string>,
) => data.filter((start) => !savedEventIds.has(start.conversation_event_id))
