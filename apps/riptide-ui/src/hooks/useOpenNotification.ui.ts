import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Clock, Effect } from 'effect'
import { toast } from 'sonner'

import {
	createSessionNotificationDestination,
	createWorkspaceSetupNotificationDestination,
	type HorizontalTabNotificationDestination,
} from '@/components/horizontal-tabs/horizontalTabNotificationDestination'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { NOTIFICATION_ARRIVAL_TOAST_ID, useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import type { NotificationKind, NotificationRow } from '@/lib/notifications/notification-row'

import { navigateToNotificationDestination } from './useNotificationDestinationNavigation.ui'

const CLEARED_ON_OPEN = new Set<NotificationKind>(['prompt_invite', 'artifact_comment', 'thread_reply', 'diff_comment'])

const currentSessionOnTask = (taskId: string): string | undefined => {
	const sessionMatch = readRouter().state.matches.find((match) => match.routeId === '/_app/sessions/$sessionId')
	// SAFETY: the router parsed this match's `$sessionId` path param as a string.
	const sessionId = sessionMatch?.params.sessionId as string | undefined
	const session = sessionId ? readBridge(SyncBridge)?.sessionsCollection.state.get(sessionId) : undefined
	return sessionId && session?.task_id === taskId ? sessionId : undefined
}

// The tab a row opens in when the horizontal tabs are available (`h.reads.tabs?.isAvailable`): send it to the provider as
// `RequestedOpenNotificationDestination({ destination })` and run `openNotification(row, () => Effect.void)` for the rest.
// `undefined` for the destinations that never opened in a tab.
export const horizontalTabDestinationOf = (row: NotificationRow): HorizontalTabNotificationDestination | undefined => {
	const destination = row.destination
	switch (destination.kind) {
		case 'session':
			return createSessionNotificationDestination(destination.sessionId)
		case 'workspace-setup':
			return createWorkspaceSetupNotificationDestination(destination.taskId)
		case 'artifact-comment':
		case 'diff-comment':
			return undefined
	}
}

// `useOpenNotification()` as a Command body: `openNotification(row)` marks the row opened, closes the inbox and the
// arrival toast, then goes to the row's destination. A session or workspace-setup destination goes through
// `openDestination`: pass one that sends `RequestedOpenNotificationDestination` to the horizontal tabs when they are
// available (see `useNotificationDestinationNavigation.ui.ts`); it defaults to plain navigation.
export const openNotification = (
	row: NotificationRow,
	openDestination: (
		destination: HorizontalTabNotificationDestination,
	) => Effect.Effect<void> = navigateToNotificationDestination,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const store = useNotificationInboxStore.getState()
		const now = yield* Clock.currentTimeMillis
		store.markOpened(row.key, now)
		if (CLEARED_ON_OPEN.has(row.kind)) {
			store.markSeen(row.key, now)
		}
		store.setOpen(false)
		toast.dismiss(NOTIFICATION_ARRIVAL_TOAST_ID)

		const destination = row.destination
		switch (destination.kind) {
			case 'session':
				return yield* openDestination(createSessionNotificationDestination(destination.sessionId))
			case 'workspace-setup':
				return yield* openDestination(createWorkspaceSetupNotificationDestination(destination.taskId))
			case 'artifact-comment': {
				const { taskId, artifactId, commentId } = destination
				const sessionId = currentSessionOnTask(taskId)
				if (sessionId) {
					return yield* navigate({
						to: '/sessions/$sessionId',
						params: { sessionId },
						search: (previous: Record<string, unknown>) => ({ ...previous, artifactId, commentId }),
					})
				}
				return yield* navigate({ to: '/tasks/$taskId', params: { taskId }, search: { artifactId, commentId } })
			}
			case 'diff-comment': {
				const { taskId, diffCommentId } = destination
				const sessionId = currentSessionOnTask(taskId)
				if (sessionId) {
					return yield* navigate({
						to: '/sessions/$sessionId',
						params: { sessionId },
						search: (previous: Record<string, unknown>) => ({
							...previous,
							diffCommentId,
							diffPresentation: 'sidebar' as const,
						}),
					})
				}
				return yield* navigate({
					to: '/tasks/$taskId',
					params: { taskId },
					search: { diffCommentId, diffPresentation: 'sidebar' },
				})
			}
		}
	})
