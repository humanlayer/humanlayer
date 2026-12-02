import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'

import type { TableSession } from '@/components/session-table/types'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { type LiveQueryRead, noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { type TaskWorkspaceSetupSource, taskWorkspaceSetupViewOf } from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { compareSessionsByActivityMinute } from '@/lib/activitySorting'
import { getWorkflowPhases } from '@/lib/workflow-phases'
import { toTableSession } from '@/utils/session-transforms'

import { taskOrgAclsStream, taskPermissionsOf, taskUserAclsStream } from '../useTaskPermissions.ui'
import { taskSettingsOf, type TaskUserSettingsRow } from '../useTaskSettings.ui'

// `useTaskDetailData(taskId)` as Streams (one Subscription each, in the page that owns the task detail state) plus the pure
// step that derives the hook's value from what they delivered. The page's Model holds each read as
// `opaque<LiveQueryRead<...>>()` (initial `noLiveQueryRead()`), `workspaceSetupSource` as `opaque<TaskWorkspaceSetupSource>()`
// (initial `noTaskWorkspaceSetupSource`), `syncAuthReady` as a boolean (`syncAuthReadyStream`, initial false), and
// `unreadSessionIds` from `zustandStream(useUnreadStore, (s) => s.unreadSessionIds)`.
//
//   Subscription.make('taskDetail:task', [taskId], ([taskId]) => taskDetailTaskStream(taskId).pipe(Stream.map(toMessage)))
//   Subscription.make('taskDetail:sessions', [taskId], ([taskId]) => taskDetailSessionsStream(taskId).pipe(Stream.map(toMessage)))
//   Subscription.make('taskDetail:orgAcls', [taskId], ([taskId]) => taskDetailOrgAclsStream(taskId).pipe(Stream.map(toMessage)))
//   Subscription.make('taskDetail:userAcls', [taskId, userId ?? null], ([taskId, userId]) =>
//     taskDetailUserAclsStream(taskId, userId ?? undefined).pipe(Stream.map(toMessage)))
//   Subscription.make('taskDetail:userSettings', [task?.id ?? null, userId ?? null], ([taskId, userId]) =>
//     taskUserSettingsStream(taskId ?? undefined, userId ?? undefined).pipe(Stream.map(toMessage)))   // useTaskSettings.ui
//   Subscription.make('taskDetail:workspaceSetup', [taskId, userHostId ?? null], ...)                 // useTaskWorkspaceSetup.ui
// then `taskDetailDataOf({...})` in `view` / `update`. `userId` is `useAuth().user?.id`, from `bridgeStream(AuthBridge)`.

// Query task.
export const taskDetailTaskStream = (taskId: string) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
	)

// Query sessions for this task (sorting is `taskDetailDataOf`'s).
export const taskDetailSessionsStream = (taskId: string) =>
	syncLiveQueryStream((q, { sessionsCollection }) =>
		q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.task_id, taskId)),
	)

// The task row `taskDetailTaskStream` reads (the hook's `task`).
export type TaskDetailTask = NonNullable<
	NonNullable<Stream.Success<ReturnType<typeof taskDetailTaskStream>>['data']>[number]
>

type ContextOf<R> = R extends LiveQueryRead<infer C> ? C : never

// `useTaskPermissions` reads the collections of the sync context: they come from the bridge, as the hook's `useSync()` did.
// The org ACL query was disabled until the task existed and the hook filtered by task id: key on the task's id.
export const taskDetailOrgAclsStream = (taskId: string | undefined) =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync) =>
			sync === null
				? Stream.make(noLiveQueryRead<ContextOf<Stream.Success<ReturnType<typeof taskOrgAclsStream>>>>())
				: taskOrgAclsStream(sync.taskOrganizationAclsCollection, taskId),
		),
	)

export const taskDetailUserAclsStream = (taskId: string | undefined, userId: string | undefined) =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync) =>
			sync === null
				? Stream.make(noLiveQueryRead<ContextOf<Stream.Success<ReturnType<typeof taskUserAclsStream>>>>())
				: taskUserAclsStream(sync.taskUserAclsCollection, taskId, userId),
		),
	)

type TaskRead = Stream.Success<ReturnType<typeof taskDetailTaskStream>>
type SessionsRead = Stream.Success<ReturnType<typeof taskDetailSessionsStream>>
type AclRows = ReadonlyArray<{ permission_level: string; subject_user_id?: string }>

export interface TaskDetailDataInput {
	readonly taskRead: TaskRead
	readonly sessionsRead: SessionsRead
	// `useSyncInternal().syncAuthReady`.
	readonly syncAuthReady: boolean
	// `useAuth().user?.id`.
	readonly userId: string | undefined
	readonly orgAcls: AclRows | undefined
	readonly userAcls: AclRows | undefined
	// `taskUserSettingsStream`'s first row.
	readonly userSettings: TaskUserSettingsRow | undefined
	readonly workspaceSetupSource: TaskWorkspaceSetupSource
	readonly unreadSessionIds: ReadonlySet<string>
}

// Keep active sessions before archived sessions, then sort each group by activity.
export const taskDetailSessionsOf = (input: {
	readonly sessionsRead: SessionsRead
	readonly taskName: string | undefined
	readonly unreadSessionIds: ReadonlySet<string>
}): TableSession[] => {
	const { sessionsRead, taskName, unreadSessionIds } = input
	if (!sessionsRead.isReady || !sessionsRead.data) {
		return []
	}
	return [...sessionsRead.data]
		.sort((a, b) => {
			// Primary: archived ASC (non-archived first)
			if (a.archived !== b.archived) {
				return a.archived ? 1 : -1
			}
			return compareSessionsByActivityMinute(a, b)
		})
		.map((s) => ({
			...toTableSession(s),
			taskName,
			isUnread: unreadSessionIds.has(s.id),
		}))
}

// Sidebar-tab availability flag for the artifact panel; the sidebar itself re-derives the full data with useTaskWorkflowInfo.
export const hasWorkflowGraphOf = (task: TaskDetailTask | undefined): boolean =>
	getWorkflowPhases(task?.workflow_type ?? null, task?.worktree_timing ?? null).length > 0

// Resolve terminal working directory based on ownership:
// - Owner: use task.default_working_directory
// - Non-owner: use task_user_settings.working_directory (requires prior session creation)
export const resolvedWorkingDirectoryOf = (input: {
	readonly isTaskOwner: boolean
	readonly task: TaskDetailTask | undefined
	readonly userWorkingDirectory: string | null
}): string | null => {
	if (input.isTaskOwner) {
		return input.task?.default_working_directory ?? null
	}
	// Non-owner: only use the working directory from their task_user_settings
	return input.userWorkingDirectory
}

// The hook's returned value.
export const taskDetailDataOf = (input: TaskDetailDataInput) => {
	const task = input.taskRead.data?.[0]
	// Electric marks a shape ready on any error, the missing access token included, so a
	// collection that never authenticated reports ready with zero rows. The page turns this
	// flag into "Task not found", so hold it until sync can authenticate.
	const isTaskReady = input.taskRead.isReady && input.syncAuthReady
	const { isOwner, canEditTask, canCreateSession } = taskPermissionsOf(
		task,
		input.userId,
		input.orgAcls,
		input.userAcls,
	)
	const {
		isOwner: isTaskOwner,
		userWorkingDirectory,
		userHostId,
		userWorkspaceBaseDirectory,
		hasUserSettings,
	} = taskSettingsOf(task, input.userId, input.userSettings)
	const sessions = taskDetailSessionsOf({
		sessionsRead: input.sessionsRead,
		taskName: task?.name,
		unreadSessionIds: input.unreadSessionIds,
	})
	const workspaceSetup = taskWorkspaceSetupViewOf(
		input.workspaceSetupSource,
		userHostId,
		task?.workspace_spec?.setupBlocksFirstSession ?? false,
	)

	return {
		task,
		isTaskReady,
		isTaskLoading: input.taskRead.isLoading,
		userId: input.userId,
		isOwner,
		canEditTask,
		canCreateSession,
		isTaskOwner,
		userHostId,
		userWorkspaceBaseDirectory,
		hasUserSettings,
		resolvedWorkingDirectory: resolvedWorkingDirectoryOf({ isTaskOwner, task, userWorkingDirectory }),
		sessions,
		hasWorkflowGraph: hasWorkflowGraphOf(task),
		workspaceSetup,
	}
}
