import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import type { SidebarSessionRow } from '@/components/sidebar-task-tree/useSidebarTaskTreeQuery.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { standaloneSessionsStream } from '@/hooks/useStandaloneSessions.ui'
import { projectsV2ListQuery } from '@/queries/projects-v2'

import {
	type ProjectTaskInput,
	type SidebarProject,
	selectProjectSidebarTasks,
	type WorkspaceRead,
} from './derive-project-sidebar'
import { readProjectMetadata, readWorkspace } from './project-sidebar-reads'
import { type ProjectSidebarWorkspaces, workspaceTaskIdsOf } from './useProjectSidebarWorkspaces.ui'

// `useProjectSidebarData(userId)` as two pieces a component wires together, as its `useProjectSidebarWorkspaces` was
// split in `useProjectSidebarWorkspaces.ui`. The Model holds `base` (`opaque<ProjectSidebarBase | null>()`, start `null`:
// the hook's data was not ready) and `workspaces` (`opaque<ProjectSidebarWorkspaces | undefined>()`, start `undefined`):
//   subscriptions: ({ props, model }) => {
//     const taskIds = workspaceTaskIdsOf(model.base?.tasks ?? []).join(',')
//     const launching = launchingTaskIdsOf(model.base?.sessions ?? []).join(',')
//     return [
//       Subscription.make('sidebarData', [props.userId], ([userId]) =>
//         projectSidebarBaseStream(userId).pipe(Stream.map((base) => Message.ChangedSidebarBase({ base })))),
//       Subscription.make('workspaces', [taskIds, launching], ([ids, launchingIds]) =>
//         projectSidebarWorkspacesStream(ids === '' ? [] : ids.split(','), launchingIds === '' ? [] : launchingIds.split(','))
//           .pipe(Stream.map((workspaces) => Message.ChangedWorkspaces({ workspaces })))),
//     ]
//   }
// (`projectSidebarWorkspacesStream` and `launchingTaskIdsOf` are `useProjectSidebarWorkspaces.ui`'s.) In `view`, the
// hook's return value is `projectSidebarDataOf(model.base, model.workspaces)`.

// What the hook returned, but for what its `useProjectSidebarWorkspaces` call read.
export interface ProjectSidebarBase {
	readonly tasks: ProjectTaskInput[]
	readonly sessions: SidebarSessionRow[]
	readonly unread: Set<string>
	readonly projects: SidebarProject[]
	readonly projectsState: 'ready' | 'error' | 'pending'
	readonly standaloneSessions: SidebarSession[]
	readonly legacySetup: Set<string>
	readonly isReady: boolean
	readonly error: unknown
	readonly retryProjects: () => void
}

export type ProjectSidebarData = Omit<ProjectSidebarBase, 'retryProjects'> & {
	readonly workspaces: Map<string, WorkspaceRead>
	readonly workspaceError: boolean
	readonly retry: () => void
}

// Deliberately uncapped and independent of board scope. This includes historical session creators.
const taskRowsStream = syncLiveQueryStream((q, { tasksCollection }) => q.from({ task: tasksCollection }))
const sessionRowsStream = syncLiveQueryStream((q, { sessionsCollection }) => q.from({ session: sessionsCollection }))
const setupRowsStream = syncLiveQueryStream((q, { taskWorkspaceSetupForHostCollection }) =>
	q.from({ setup: taskWorkspaceSetupForHostCollection }),
)

const projectsListStream = apiQueryStream((api) => projectsV2ListQuery(api.queryClient))
const archivedProjectsListStream = apiQueryStream((api) => ({
	...api.queryClient.projects.v2.list.queryOptions({ input: { archived: true } }),
	queryKey: ['projects', 'v2', 'archived'],
}))

export const projectSidebarBaseStream = (userId: string): Stream.Stream<ProjectSidebarBase> =>
	Stream.suspend(() => {
		// `useMemo` over the two row lists: the tasks keep their identity while neither list changed.
		let memo: { taskData: unknown; sessionData: unknown; tasks: ProjectTaskInput[] } | undefined = undefined
		return Stream.zipLatestAll(
			taskRowsStream,
			sessionRowsStream,
			setupRowsStream,
			projectsListStream,
			archivedProjectsListStream,
			zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
			standaloneSessionsStream({ userId, limit: 5 }),
		).pipe(
			Stream.map(
				([
					taskQuery,
					sessionQuery,
					setupQuery,
					projectsQuery,
					archivedProjectsQuery,
					unread,
					standalone,
				]): ProjectSidebarBase => {
					if (
						memo === undefined ||
						memo.taskData !== taskQuery.data ||
						memo.sessionData !== sessionQuery.data
					) {
						memo = {
							taskData: taskQuery.data,
							sessionData: sessionQuery.data,
							tasks: selectProjectSidebarTasks(taskQuery.data ?? [], sessionQuery.data ?? [], userId),
						}
					}
					const { tasks } = memo
					const sessions: SidebarSessionRow[] = (sessionQuery.data ?? [])
						.filter((session) => !session.archived && session.status !== 'draft')
						.map((session) => ({
							sessionId: session.id,
							taskId: session.task_id,
							ownerUserId: session.resource_owner_user_id,
							hostId: session.host_id,
							sessionName: session.title,
							sessionTitle: session.summary,
							sessionStatus: session.status,
							sessionCreatedAt: session.created_at,
							sessionLastActivityAt: session.last_activity_at,
							messageCount: session.num_events,
							labels: session.labels,
						}))
					const metadata = readProjectMetadata(projectsQuery, archivedProjectsQuery)
					return {
						tasks,
						sessions,
						unread,
						projects: metadata.projects,
						projectsState: metadata.projectsState,
						standaloneSessions: standalone.sessions,
						legacySetup: new Set(
							(setupQuery.data ?? [])
								.filter((setup) => setup.status !== 'done' && !setup.error)
								.map((setup) => `${setup.task_id}:${setup.host_id}`),
						),
						isReady: taskQuery.isReady && sessionQuery.isReady && setupQuery.isReady && standalone.isReady,
						error: metadata.error ?? (taskQuery.isError || sessionQuery.isError || setupQuery.isError),
						retryProjects: () => {
							void projectsQuery.refetch()
							void archivedProjectsQuery.refetch()
						},
					}
				},
			),
		)
	})

// The hook's return value. A task whose workspace has not been reported is `pending`, as a new query was in `useQueries`.
export const projectSidebarDataOf = (
	base: ProjectSidebarBase,
	workspaces: ProjectSidebarWorkspaces | undefined,
): ProjectSidebarData => {
	const { retryProjects, ...rest } = base
	return {
		...rest,
		workspaces: new Map<string, WorkspaceRead>(
			workspaceTaskIdsOf(base.tasks).map((taskId) => [
				taskId,
				workspaces?.workspaces.get(taskId) ?? readWorkspace(undefined),
			]),
		),
		workspaceError: workspaces?.workspaceError ?? false,
		retry: () => {
			retryProjects()
			workspaces?.retryWorkspaces()
		},
	}
}
