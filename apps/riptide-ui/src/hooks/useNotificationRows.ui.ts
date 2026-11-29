import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { AuthBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import type { NotificationRow } from '@/lib/notifications/notification-row'
import { deriveNotificationRows } from '@/lib/notifications/notification-rows'

import { minuteClockStream } from './useMinuteClock.ui'

const sessionsStream = () =>
	syncLiveQueryStream((q, { sessionsCollection }) => q.from({ sessions: sessionsCollection }))
const approvalsStream = () =>
	syncLiveQueryStream((q, { approvalsCollection }) => q.from({ approvals: approvalsCollection }))
const tasksStream = () => syncLiveQueryStream((q, { tasksCollection }) => q.from({ tasks: tasksCollection }))
const artifactsStream = () =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) => q.from({ artifacts: artifactsMetadataCollection }))
const artifactCommentsStream = () =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) => q.from({ comments: artifactCommentsCollection }))
const diffCommentsStream = () =>
	syncLiveQueryStream((q, { diffCommentsCollection }) => q.from({ comments: diffCommentsCollection }))
const workspaceSetupsStream = () =>
	syncLiveQueryStream((q, { taskWorkspaceSetupForHostCollection }) =>
		q.from({ setups: taskWorkspaceSetupForHostCollection }),
	)

export interface NotificationRows {
	readonly rows: NotificationRow[]
	readonly synced: boolean
}

const NO_USER: NotificationRows = { rows: [], synced: false }

// `useNotificationRows()` as a Stream of `{ rows, synced }` (schema: `opaque<NotificationRows>()`). It reads the user,
// the sync state, the minute clock, the inbox, settings and unread stores itself.
//   Subscription.make('notificationRows', notificationRowsStream().pipe(Stream.map((value) => Message.ChangedRows({ value }))))
export const notificationRowsStream = (): Stream.Stream<NotificationRows> =>
	Stream.zipLatestAll(
		bridgeStream(AuthBridge).pipe(
			Stream.map((auth) => auth.user?.id ?? null),
			Stream.changes,
		),
		bridgeStream(SyncInternalBridge).pipe(
			Stream.map((internal) => internal?.syncAuthReady ?? false),
			Stream.changes,
		),
		minuteClockStream(),
		zustandStream(useNotificationInboxStore, (state) => state.seen),
		zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled),
		zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
		sessionsStream(),
		approvalsStream(),
		tasksStream(),
		artifactsStream(),
		artifactCommentsStream(),
		diffCommentsStream(),
		workspaceSetupsStream(),
	).pipe(
		Stream.map(
			([
				userId,
				syncAuthReady,
				now,
				seen,
				multiplayerPromptingEnabled,
				unreadSessionIds,
				sessions,
				approvals,
				tasks,
				artifacts,
				artifactComments,
				diffComments,
				workspaceSetups,
			]): NotificationRows => {
				if (!userId) {
					return NO_USER
				}
				const synced =
					syncAuthReady &&
					[sessions, approvals, tasks, artifacts, artifactComments, diffComments, workspaceSetups].every(
						(query) => query.isReady,
					)
				const rows = deriveNotificationRows({
					userId,
					now,
					seen,
					multiplayerPromptingEnabled,
					unreadSessionIds,
					sessions: sessions.data ?? [],
					approvals: approvals.data ?? [],
					tasks: tasks.data ?? [],
					artifacts: artifacts.data ?? [],
					artifactComments: artifactComments.data ?? [],
					diffComments: diffComments.data ?? [],
					workspaceSetups: workspaceSetups.data ?? [],
				})
				return { rows, synced }
			},
		),
	)
