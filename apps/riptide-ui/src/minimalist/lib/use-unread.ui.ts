import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'
import { toast } from 'sonner'

import { navigate } from '@/effect-ui/router.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'

// `useTaskUnread(sessions)` as a Stream: whether any of the task's sessions has a turn you haven't read. Key the
// Subscription on the ids as one string, `sessions.map((session) => session.id).join(',')`:
//   Subscription.make('unread', [idsKey], ([idsKey]) => taskUnreadStream(idsKey).pipe(Stream.map((unread) => ChangedUnread({ unread }))))
export const taskUnreadStream = (sessionIdsKey: string): Stream.Stream<boolean> => {
	const ids = sessionIdsKey === '' ? [] : sessionIdsKey.split(',')
	return zustandStream(useUnreadStore, (state) => ids.some((id) => state.unreadSessionIds.has(id)))
}

// `useUnreadActions().markUnread(taskId, latestSessionId)` for a Command body. `openTaskId` is `useOpenTaskId()` (read it
// with `openTaskRouteStream`/`openTaskIdFromRoute` in `./data.ui`). Marking the open task unread steps back to the home
// screen first, since the open thread clears the dot the moment it appears. The toast goes through Sonner, which
// `SonnerToastBridge` forwards to the minimalist toast.
export const markTaskUnreadEffect = (
	taskId: string,
	latestSessionId: string,
	openTaskId: string | undefined,
): Effect.Effect<void> => {
	const mark = Effect.sync(() => useUnreadStore.getState().markUnread(latestSessionId))
	if (taskId !== openTaskId) {
		return mark
	}
	return navigate({ to: '/', search: {} }).pipe(
		Effect.andThen(mark),
		Effect.andThen(Effect.sync(() => void toast('Marked as unread'))),
	)
}

// `useUnreadActions().markRead(sessions)` for a Command body.
export const markSessionsReadEffect = (sessionIds: readonly string[]): Effect.Effect<void> =>
	Effect.sync(() => {
		for (const id of sessionIds) {
			useUnreadStore.getState().markRead(id)
		}
	})
