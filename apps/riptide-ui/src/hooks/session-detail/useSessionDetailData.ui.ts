import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { Stream } from 'effect'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { sessionEvents } from '@/hooks/useSessionEvents.ui'
import { sessionPermissionsOf } from '@/hooks/useSessionPermissions.ui'
import type { TaskPermissions } from '@/hooks/useTaskPermissions.ui'

// `useSessionDetailData(sessionId, userId)` as five Streams and one pure function. The owner's Model holds each read
// (`opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`), `syncAuthReady: boolean` (initially `false`),
// `multiplayerPromptingEnabled: boolean`, `org: opaque<OrgMembersState>()` (`orgMembersStream`, `@/hooks/useOrgMembers.ui`),
// `taskPermissions: opaque<TaskPermissions>()` (`taskPermissionsStream`, `@/hooks/useTaskPermissions.ui`) and `now`
// (`multiplayerPromptingNowStream`, `@/hooks/useMultiplayerPromptingNow.ui`, started from `Date.now()` in `init`).
//   Subscription.make('session', [sessionId], ([sessionId]) => sessionDetailSessionStream(sessionId).pipe(Stream.map(ChangedSession)))
//   Subscription.make('events', [sessionId], ...sessionDetailEventsStream(sessionId)...)
//   Subscription.make('approvals', [sessionId], ...sessionDetailApprovalsStream(sessionId)...)
//   Subscription.make('queuedMessages', [sessionId], ...sessionDetailQueuedMessagesStream(sessionId)...)
//   Subscription.make('syncAuthReady', syncAuthReadyStream().pipe(Stream.map(ChangedSyncAuthReady)))
//   Subscription.make('multiplayerPromptingEnabled', multiplayerPromptingEnabledStream().pipe(...))
// The task permissions Subscription is keyed on `taskForPermissionCheckOf(session)`'s `id` and `resource_owner_user_id`
// (null while there is no task); the clock one on the session's `multiplayer_prompting_expires_at` string. In `view`:
//   sessionDetailDataOf({ sessionRead, eventsRead, approvalsRead, queuedMessagesRead, syncAuthReady, ... })

export const sessionDetailSessionStream = (sessionId: string) =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId)),
	)

// Only the indexable eq(session_id) predicate lives in the query: a not() conjunct defeats index optimization in tanstack-db.
export const sessionDetailEventsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { eventsCollection }) =>
		q.from({ events: eventsCollection }).where(({ events }) => eq(events.session_id, sessionId)),
	)

export const sessionDetailApprovalsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { approvalsCollection }) =>
		q.from({ approvals: approvalsCollection }).where(({ approvals }) => eq(approvals.session_id, sessionId)),
	)

export const sessionDetailQueuedMessagesStream = (sessionId: string) =>
	syncLiveQueryStream((q, { queuedMessagesCollection }) =>
		q
			.from({ queuedMessages: queuedMessagesCollection })
			.where(({ queuedMessages }) =>
				and(eq(queuedMessages.session_id, sessionId), eq(queuedMessages.status, 'pending')),
			),
	)

// `useSyncInternal().syncAuthReady`; false while there is no sync context.
export const syncAuthReadyStream = (): Stream.Stream<boolean> =>
	bridgeStream(SyncInternalBridge).pipe(
		Stream.map((internal) => internal?.syncAuthReady ?? false),
		Stream.changes,
	)

export const multiplayerPromptingEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled)

type SessionRead = Stream.Success<ReturnType<typeof sessionDetailSessionStream>>
type EventsRead = Stream.Success<ReturnType<typeof sessionDetailEventsStream>>
type ApprovalsRead = Stream.Success<ReturnType<typeof sessionDetailApprovalsStream>>
type QueuedMessagesRead = Stream.Success<ReturnType<typeof sessionDetailQueuedMessagesStream>>

export type SessionDetailSessionRow = NonNullable<SessionRead['data']>[number]

// The task the permission check reads: key the task-permissions Subscription on its `id` and `resource_owner_user_id`.
export const taskForPermissionCheckOf = (session: SessionDetailSessionRow | undefined) =>
	session?.task_id ? { id: session.task_id, resource_owner_user_id: session.resource_owner_user_id } : undefined

export interface SessionDetailDataInput {
	readonly sessionRead: SessionRead
	readonly eventsRead: EventsRead
	readonly approvalsRead: ApprovalsRead
	readonly queuedMessagesRead: QueuedMessagesRead
	readonly syncAuthReady: boolean
	readonly multiplayerPromptingEnabled: boolean
	readonly membersMap: Map<string, OrgMember>
	readonly taskPermissions: TaskPermissions
	readonly userId: string | undefined
	readonly nowMillis: number
}

// The hook's return value, computed from what the Model holds.
export const sessionDetailDataOf = (input: SessionDetailDataInput) => {
	const session = input.sessionRead.data?.[0]
	// Electric marks a shape ready on any error, the missing access token included, so a collection that never
	// authenticated reports ready with zero rows. Hold the flag until sync can authenticate.
	const isSessionReady = input.sessionRead.isReady && input.syncAuthReady
	const { accessLevel, canManageSession, canSendPrompt, canResolveApproval } = sessionPermissionsOf(
		session,
		input.userId,
		input.taskPermissions.effectivePermission,
		input.multiplayerPromptingEnabled,
		input.nowMillis,
	)
	const conversation = sessionEvents({
		eventsQueryData: input.eventsRead.data,
		approvalsQueryData: input.approvalsRead.data,
		queuedMessageUserIds: (input.queuedMessagesRead.data ?? []).map((message) => message.user_id),
		membersMap: input.membersMap,
	})
	return {
		session,
		isSessionReady,
		isSessionLoading: input.sessionRead.isLoading,
		approvals: input.approvalsRead.data,
		approvalsReady: input.approvalsRead.isReady,
		hasTaskEditPermission: input.taskPermissions.canCreateSession,
		accessLevel,
		canManageSession,
		canSendPrompt,
		canResolveApproval,
		conversation,
	}
}

export type SessionDetailSession = NonNullable<ReturnType<typeof sessionDetailDataOf>['session']>
export type SessionConversation = ReturnType<typeof sessionDetailDataOf>['conversation']
