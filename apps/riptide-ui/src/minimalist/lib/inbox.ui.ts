import { Clock, Effect, type Stream } from 'effect'
import { toast } from 'sonner'

import type { HorizontalTabNotificationDestination } from '@/components/horizontal-tabs/horizontalTabNotificationDestination'
import { NOTIFICATION_ARRIVAL_TOAST_ID, useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { type NotificationRows, notificationRowsStream } from '@/hooks/useNotificationRows.ui'
import { openNotification } from '@/hooks/useOpenNotification.ui'
import type { NotificationRow } from '@/lib/notifications/notification-row'
import { openInTaskEffect } from '@/minimalist/lib/thread-panel.ui'

// `useMinimalistInbox()` as its two parts, plus `dismissNotification`.
//   rows and synced: `minimalistInboxStream()` is `useNotificationRows()`'s stream. The Model field holds
//     `opaque<MinimalistInbox>()`:
//       Subscription.make('inbox', minimalistInboxStream().pipe(Stream.map((inbox) => Message.ChangedInbox({ inbox }))))
//   openNotification(row): `openMinimalistNotification(row)` in a Command body. The hook ended with
//     `closeSidebarOnNarrow()`, which the consumer sends in the same `update` that runs the Command:
//       $.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(OpenNotification.make({ row }))
export type MinimalistInbox = NotificationRows

export const minimalistInboxStream = (): Stream.Stream<MinimalistInbox> => notificationRowsStream()

// Comment destinations match the shared inbox's seen/open rules but replace the task panel's target rather than merge
// it; every other destination is the shared inbox's `openNotification` (pass its `openDestination` as it does).
export const openMinimalistNotification = (
	row: NotificationRow,
	openDestination?: (destination: HorizontalTabNotificationDestination) => Effect.Effect<void>,
): Effect.Effect<void> => {
	const destination = row.destination
	if (destination.kind !== 'artifact-comment' && destination.kind !== 'diff-comment') {
		return openNotification(row, openDestination)
	}
	return Effect.gen(function* () {
		const store = useNotificationInboxStore.getState()
		const now = yield* Clock.currentTimeMillis
		store.markOpened(row.key, now)
		store.markSeen(row.key, now)
		store.setOpen(false)
		toast.dismiss(NOTIFICATION_ARRIVAL_TOAST_ID)
		yield* openInTaskEffect(
			destination.taskId,
			destination.kind === 'artifact-comment'
				? { artifactId: destination.artifactId, commentId: destination.commentId }
				: { diffCommentId: destination.diffCommentId },
		)
	})
}

/** Approvals stay until answered; other rows use the main inbox's persisted seen timestamp. */
export function dismissNotification(row: NotificationRow): boolean {
	if (!row.dismissible) return false
	useNotificationInboxStore.getState().markSeen(row.key, Date.now())
	return true
}
