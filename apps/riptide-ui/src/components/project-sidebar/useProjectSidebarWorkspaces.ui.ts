import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Stream } from 'effect'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { readQueryClient } from '@/effect-ui/query.ui'

import type { ProjectTaskInput, WorkspaceRead, WorkspaceStatus } from './derive-project-sidebar'
import { readWorkspace, workspaceRefetchInterval } from './project-sidebar-reads'

// `useProjectSidebarWorkspaces(tasks, sessions)` as two pieces a component wires together. The Model holds `workspaces`
// (`opaque<ProjectSidebarWorkspaces | undefined>()`, start `undefined`; the hook's first render had every task `pending`):
//   subscriptions: ({ props }) => {
//     const taskIds = workspaceTaskIdsOf(props.tasks).join(',')
//     const launching = launchingTaskIdsOf(props.sessions).join(',')
//     return [
//       Subscription.make('workspaces', [taskIds, launching], ([ids, launchingIds]) =>
//         projectSidebarWorkspacesStream(ids === '' ? [] : ids.split(','), launchingIds === '' ? [] : launchingIds.split(','))
//           .pipe(Stream.map((workspaces) => Message.ChangedWorkspaces({ workspaces })))),
//     ]
//   }
// It restarts when the API client or either list changes, as `useQueries` followed its options; the cache keeps each task's last status.

export interface ProjectSidebarWorkspaces {
	readonly workspaces: Map<string, WorkspaceRead>
	readonly workspaceError: boolean
	readonly retryWorkspaces: () => void
}

type WorkspaceQueryResult = QueryObserverResult<WorkspaceStatus>

/** The tasks the hook reads a workspace for: those with a `workspaceId`. */
export const workspaceTaskIdsOf = (tasks: ReadonlyArray<ProjectTaskInput>): string[] =>
	tasks.filter((task) => task.workspaceId).map((task) => task.taskId)

/** The tasks with a session that is about to run or running again: their workspaces poll while that holds. */
export const launchingTaskIdsOf = (
	sessions: ReadonlyArray<{ readonly taskId: string; readonly sessionStatus?: string | null | undefined }>,
): string[] =>
	sessions
		.filter((session) => ['ready_for_launch', 'launching', 'resuming'].includes(session.sessionStatus ?? ''))
		.map((session) => session.taskId)

const snapshotOf = (taskIds: ReadonlyArray<string>, results: ReadonlyArray<WorkspaceQueryResult>) => ({
	workspaces: new Map(taskIds.map((taskId, index) => [taskId, readWorkspace(results[index])])),
	workspaceError: results.some((result) => result.isError),
	retryWorkspaces: () => {
		for (const result of results) {
			void result.refetch()
		}
	},
})

/** Authoritative, task-scoped workspace reads; no client filesystem or host-colocation assumptions. */
export const projectSidebarWorkspacesStream = (
	workspaceTaskIds: ReadonlyArray<string>,
	launchingTaskIds: ReadonlyArray<string>,
): Stream.Stream<ProjectSidebarWorkspaces> => {
	const launching = new Set(launchingTaskIds)
	return bridgeStream(ApiBridge).pipe(
		Stream.switchMap(({ queryClient: api }) =>
			Stream.suspend(() => {
				const observer = new QueriesObserver<Array<WorkspaceQueryResult>>(
					readQueryClient(),
					workspaceTaskIds.map((taskId) => ({
						...api.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
						refetchInterval: (query: { state: { data: Parameters<typeof workspaceRefetchInterval>[1] } }) =>
							workspaceRefetchInterval(launching.has(taskId), query.state.data),
					})),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					// SAFETY: every query of this observer is a getStatus query, so each result is a WorkspaceQueryResult.
					read: () => observer.getCurrentResult() as WorkspaceQueryResult[],
				}).pipe(Stream.map((results) => snapshotOf(workspaceTaskIds, results)))
			}),
		),
	)
}
