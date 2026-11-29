import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Stream } from 'effect'

import { LAUNCHER_FALLBACK_SLASH_COMMANDS } from '@/components/launcher-v3/prompt/launcher-slash-commands'
import { RESPONSE_SLASH_COMMANDS } from '@/constants/response-slash-commands'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readQueryClient } from '@/effect-ui/query.ui'
import { pathnameStream, pathParamStream, searchParamStream } from '@/effect-ui/router.ui'
import { resolveAgentSlashCommands } from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import type { HostClock } from '@/minimalist/lib/host-clock'
import { hostClockStream } from '@/minimalist/lib/host-clock.ui'
import type { WorkspaceStatus } from '@/minimalist/lib/workspace-setup'
import { projectsV2ListQuery } from '@/queries/projects-v2'

import {
	type CheckedHost,
	type HostRow,
	type HostView,
	hostViewsOf,
	openTaskIdOf,
	orderTaskSessions,
	recentSourceDirectories,
	resumeCheckOptions,
	sessionThreadOf,
	toHostView,
	withSlashCommandKinds,
	withTaskArtifacts,
} from './data'

// The hooks of `data.ts`, as Streams and plain functions. `useXxx()` read several sources and combined them in render:
// here each source is a Stream a Subscription declares (its result lands in a Model field, `opaque<...>()`), and the
// combining is a function of those fields, called in `view` or `update`. Values the hook's name does not change
// (`buildTaskTree`, `hostViewsOf`, `orderTaskSessions`, ...) are the very functions the React hook calls, imported from
// `./data`. The signed-in user is `browserAuthStream()` (`user?.id`), the local host id `localHostIdStream()`, the
// clock `hostClockStream()`.

// -- The task tree ---------------------------------------------------------------------------------------------------

// `useTaskTree(archived, scope)`, from these reads, then `buildTaskTree({ ... })` from `./data`:
//   tasks:             taskTreeTasksStream(archived)             key the Subscription on [archived]
//   sessions:          allSessionsStream()                       `.data ?? []`
//   projects:          projectsStream()                          `.data` and `.isPending`
//   archivedProjects:  archivedProjectsStream()                  `.data?.projects`
//   projectByTask, failedWorkspaceTasks: workspaceProjectsStream(workspaceTaskIdsKey(tasks))
//   setupFailed:       failedSetupsStream(failedSetupsKey(settingUpTaskIds(sessions)))  (workspace-setup.ui.ts)
//   isReady:           tasks.isReady && sessions.isReady && !projects.isPending
export const taskTreeTasksStream = (archived: boolean) =>
	syncLiveQueryStream((q, { tasksCollection: tasks }) =>
		q
			.from({ tasks })
			.where(({ tasks }) =>
				archived ? eq(tasks.archived, true) : and(eq(tasks.archived, false), eq(tasks.is_draft, false)),
			),
	)

// `useLiveQuery((q) => q.from({ sessions }), [sessions])`.
export const allSessionsStream = () =>
	syncLiveQueryStream((q, { sessionsCollection: sessions }) => q.from({ sessions }))

// `useProjects()`: the result of the project list query, `.data` being the projects.
export const projectsStream = () =>
	apiQueryStream((api) => ({
		...projectsV2ListQuery(api.queryClient),
		select: (result: RiptideApiOutputs['projects']['v2']['list']) => result.projects,
	}))

// The archived projects the tree adds to its names (`.data?.projects`).
export const archivedProjectsStream = () =>
	apiQueryStream(({ queryClient: api }) => ({
		...api.projects.v2.list.queryOptions({ input: { archived: true } }),
		queryKey: ['projects', 'v2', 'archived'],
	}))

// The tasks in a workspace, as the key a Subscription depends on.
export const workspaceTaskIdsKey = (tasks: ReadonlyArray<{ id: string; workspace_id: string | null }>): string =>
	tasks
		.filter((task) => task.workspace_id)
		.map((task) => task.id)
		.join(',')

export type WorkspaceProjects = {
	readonly projectByTask: ReadonlyMap<string, string | undefined>
	readonly failedWorkspaceTasks: ReadonlySet<string>
}

type WorkspaceRow = { readonly taskId: string; readonly projectId: string | undefined; readonly isError: boolean }

const sameRows = (left: ReadonlyArray<WorkspaceRow>, right: ReadonlyArray<WorkspaceRow>) =>
	left.length === right.length &&
	left.every(
		(row, index) =>
			row.taskId === right[index]?.taskId &&
			row.projectId === right[index]?.projectId &&
			row.isError === right[index]?.isError,
	)

// `useQueries` over each workspace task's status: which project each task belongs to and which reads failed. The set and
// map change identity only when a task's project or failure does, so the tree recomputes only then.
//   Subscription.make('workspace-projects', [workspaceTaskIdsKey(tasks)], ([key]) =>
//     workspaceProjectsStream(key).pipe(Stream.map((projects) => Message.ChangedWorkspaceProjects({ projects }))))
export const workspaceProjectsStream = (taskIdsKey: string): Stream.Stream<WorkspaceProjects> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const taskIds = taskIdsKey === '' ? [] : taskIdsKey.split(',')
				const observer = new QueriesObserver(
					readQueryClient(),
					taskIds.map((taskId) =>
						api.queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
					),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					// SAFETY: each observer was built from `getStatus.queryOptions`, so its data is `WorkspaceStatus`.
					read: () => observer.getCurrentResult() as ReadonlyArray<QueryObserverResult<WorkspaceStatus>>,
				}).pipe(
					Stream.map(
						(results): ReadonlyArray<WorkspaceRow> =>
							taskIds.map((taskId, index) => ({
								taskId,
								projectId: results[index]?.data?.workspace.projectId,
								isError: results[index]?.isError === true,
							})),
					),
					Stream.changesWith(sameRows),
					Stream.map((rows) => ({
						projectByTask: new Map(rows.map((row) => [row.taskId, row.projectId])),
						failedWorkspaceTasks: new Set(rows.filter((row) => row.isError).map((row) => row.taskId)),
					})),
				)
			}),
		),
	)

// -- One task, one session ---------------------------------------------------------------------------------------------

// `useTask(taskId)`: the task row and its sessions. Key both Subscriptions on [taskId]; a null id reads as ready and empty.
export const taskRowStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, { tasksCollection: tasks }) =>
		taskId ? q.from({ tasks }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	)

export const taskSessionsStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, { sessionsCollection: sessions }) =>
		taskId ? q.from({ sessions }).where(({ sessions }) => eq(sessions.task_id, taskId)) : undefined,
	)

// The hook's `{ task, sessions, isReady }`; sessions oldest first.
export const taskOf = (
	taskRead: Stream.Success<ReturnType<typeof taskRowStream>>,
	sessionsRead: Stream.Success<ReturnType<typeof taskSessionsStream>>,
) => ({
	task: taskRead.data?.[0] ?? null,
	sessions: orderTaskSessions(sessionsRead.data ?? []),
	isReady: taskRead.isReady && sessionsRead.isReady,
})

// `useSession(sessionId)`. Key the Subscription on [sessionId]; `sessionOf(read)` is the hook's value.
export const sessionStream = (sessionId: string | null) =>
	syncLiveQueryStream((q, { sessionsCollection: sessions }) =>
		sessionId ? q.from({ sessions }).where(({ sessions }) => eq(sessions.id, sessionId)) : undefined,
	)

export const sessionOf = (read: Stream.Success<ReturnType<typeof sessionStream>>) => read.data?.[0] ?? null

// -- The task on screen ------------------------------------------------------------------------------------------------

export type OpenTaskRoute = {
	readonly taskId: string | undefined
	readonly sessionId: string | undefined
	readonly searchTask: string | undefined
	readonly pathname: string
}

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

// What `useOpenTaskId` reads from the address. Read the open session with `sessionStream(route.taskId ? null :
// (route.sessionId ?? null))`, then `openTaskIdOf({ taskId, sessionTaskId: session?.task_id, pathname, searchTask })`.
export const openTaskRouteStream = (): Stream.Stream<OpenTaskRoute> =>
	Stream.zipLatestAll(
		pathParamStream('taskId'),
		pathParamStream('sessionId'),
		searchParamStream('task'),
		pathnameStream(),
	).pipe(
		Stream.map(([taskId, sessionId, searchTask, pathname]) => ({
			taskId,
			sessionId,
			searchTask: stringOrUndefined(searchTask),
			pathname,
		})),
	)

export const openTaskIdFromRoute = (route: OpenTaskRoute, sessionTaskId: string | null | undefined) =>
	openTaskIdOf({ taskId: route.taskId, sessionTaskId, pathname: route.pathname, searchTask: route.searchTask })

// -- A session's thread ------------------------------------------------------------------------------------------------

// `useSessionThread(sessionId)`: four reads, keyed on [sessionId]; `sessionThreadFrom(reads)` is the hook's value.
export const threadSessionStream = (sessionId: string) => sessionStream(sessionId)

export const threadEventsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { eventsCollection: events }) =>
		q.from({ events }).where(({ events }) => eq(events.session_id, sessionId)),
	)

export const threadApprovalsStream = (sessionId: string) =>
	syncLiveQueryStream((q, { approvalsCollection: approvals }) =>
		q
			.from({ approvals })
			.where(({ approvals }) => and(eq(approvals.session_id, sessionId), eq(approvals.status, 'pending'))),
	)

export const threadQueuedStream = (sessionId: string) =>
	syncLiveQueryStream((q, { queuedMessagesCollection: queuedMessages }) =>
		q
			.from({ queuedMessages })
			.where(({ queuedMessages }) =>
				and(eq(queuedMessages.session_id, sessionId), eq(queuedMessages.status, 'pending')),
			),
	)

export const sessionThreadFrom = (reads: {
	session: Stream.Success<ReturnType<typeof threadSessionStream>>
	events: Stream.Success<ReturnType<typeof threadEventsStream>>
	approvals: Stream.Success<ReturnType<typeof threadApprovalsStream>>
	queued: Stream.Success<ReturnType<typeof threadQueuedStream>>
}) =>
	sessionThreadOf({
		session: reads.session.data?.[0] ?? null,
		events: reads.events.data ?? [],
		approvals: reads.approvals.data ?? [],
		queued: reads.queued.data ?? [],
		isReady: reads.session.isReady && reads.events.isReady,
	})

// -- Hosts -------------------------------------------------------------------------------------------------------------

// `useHosts()`: the online host rows (`onlineHostsStream()`), then `hostViewsOf(read.data ?? [], userId, clock, checked,
// localHostId)` from `./data`. `isReady` is `read.isReady`.
export const onlineHostsStream = () => syncLiveQueryStream((q, { onlineHostsCollection: hosts }) => q.from({ hosts }))

// `useHost(hostId, daemonUserId)`: key the Subscription on [hostId, daemonUserId]; `hostViewOf(...)` is the hook's `host`.
export const hostRowStream = (hostId: string | null | undefined, daemonUserId: string | null | undefined) =>
	syncLiveQueryStream((q, { onlineHostsCollection: hosts }) =>
		hostId && daemonUserId
			? q.from({ hosts }).where(({ hosts }) => and(eq(hosts.host_id, hostId), eq(hosts.user_id, daemonUserId)))
			: undefined,
	)

export const hostViewOf = (
	read: Pick<Stream.Success<ReturnType<typeof hostRowStream>>, 'data'>,
	clock: HostClock,
	checked: Map<string, CheckedHost> | undefined,
	localHostId: string | null | undefined,
) => {
	const host: HostRow | undefined = read.data?.[0]
	return host ? toHostView(host, clock, checked, localHostId) : null
}

// `useResumeCheck(resumedAt)`: after a wake, the API's own view of the hosts for a minute. Key the Subscription on
// [clock.resumedAt] and pass the result to `hostViewsOf` / `hostViewOf` as `checked`.
export const resumeCheckStream = (resumedAt: number): Stream.Stream<Map<string, CheckedHost> | undefined> =>
	apiQueryStream((api) => resumeCheckOptions(api.client, resumedAt)).pipe(
		Stream.map((query) => query.data),
		Stream.changesWith((left, right) => Object.is(left, right)),
	)

// `useHosts()` whole: `{ hosts, isReady }` from the host rows, the signed-in user, the local host id, the clock and the
// API's resume check, combined as the hook combined them. The clock ticks, so the views are rebuilt every 15 s as they were.
//   Subscription.make('hosts', hostViewsStream().pipe(Stream.map((read) => Message.ChangedHosts({ read }))))
export const hostViewsStream = (): Stream.Stream<{ readonly hosts: HostView[]; readonly isReady: boolean }> =>
	Stream.zipLatestAll(
		onlineHostsStream(),
		browserAuthStream().pipe(
			Stream.map((auth) => auth.user?.id),
			Stream.changes,
		),
		localHostIdStream(),
		hostClockStream(),
		hostClockStream().pipe(
			Stream.map((clock) => clock.resumedAt),
			Stream.changes,
			Stream.switchMap(resumeCheckStream),
		),
	).pipe(
		Stream.map(([read, userId, localHostId, clock, checked]) => ({
			hosts: hostViewsOf(read.data ?? [], userId, clock, checked, localHostId),
			isReady: read.isReady,
		})),
	)

// -- Directories, artifacts, commands ----------------------------------------------------------------------------------

const sameStrings = (left: readonly string[], right: readonly string[]) =>
	left.length === right.length && left.every((value, index) => value === right[index])

// `useRecentDirectories(hostId)` (the minimalist one): the directories this user ran sessions in, worktrees counted as
// the directory they started from. `userId` is the signed-in user's id; key the Subscription on [hostId, userId].
export const recentSourceDirectoriesStream = (
	hostId: string | null,
	userId: string | null | undefined,
): Stream.Stream<readonly string[]> =>
	Stream.zipLatestWith(
		recentDirectoriesStream(hostId ?? undefined, userId),
		syncLiveQueryStream((q, { tasksCollection }) =>
			q.from({ tasks: tasksCollection }).select(({ tasks }) => ({
				default_working_directory: tasks.default_working_directory,
				workspace_spec: tasks.workspace_spec,
			})),
		),
		(recent, tasks) => recentSourceDirectories(recentDirectoriesOf(recent.data), tasks.data ?? []),
	).pipe(Stream.changesWith(sameStrings))

// `useTaskArtifacts(taskId)`: the task's artifacts, newest first. Key the Subscription on [taskId].
export const artifactsOfTaskStream = (taskId: string | null) => taskArtifactsStream(taskId ?? undefined)

// `useSlashCommands(...)`: with `agentCommandDiscoveryEnabledStream()`, `agentSlashCommandRowsStream(...)`,
// `settleWorkspacePath` and `discoverWorkspaceAgentCommandsStream(...)` from `use-agent-slash-commands.ui.ts` doing what
// `useAgentSlashCommands` did, this is its value from the rows.
export const slashCommandsOf = ({
	rows,
	discoveryEnabled,
	hostId,
	workspacePath,
	agent,
	continuingSession = false,
}: {
	rows: Parameters<typeof resolveAgentSlashCommands>[0]['rows']
	discoveryEnabled: boolean
	hostId: string | null
	workspacePath: string | null
	agent: CodingAgent | null
	continuingSession?: boolean
}) =>
	withSlashCommandKinds(
		resolveAgentSlashCommands({
			rows,
			discoveryEnabled,
			hostId,
			agent,
			workspacePath,
			fallbackCommands: continuingSession ? RESPONSE_SLASH_COMMANDS : LAUNCHER_FALLBACK_SLASH_COMMANDS,
			omitStartOfMessageOnly: !continuingSession,
		}),
	)

// `useRecentArtifacts()`: every artifact you can see, newest first, up to 300 (`recentArtifactsOf(read)`).
export const recentArtifactsStream = () =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		q
			.from({ artifact: artifactsMetadataCollection })
			.where(({ artifact }) => eq(artifact.is_deleted, false))
			.select(({ artifact }) => ({
				id: artifact.id,
				file_name: artifact.file_name,
				task_id: artifact.task_id,
				task_slug: artifact.task_slug,
				last_updated_at: artifact.last_updated_at,
				resource_owner_user_id: artifact.resource_owner_user_id,
				share_key: artifact.share_key,
				share_enabled: artifact.share_enabled,
			}))
			.orderBy(({ artifact }) => artifact.last_updated_at, 'desc')
			.limit(300),
	)

export const recentArtifactsOf = (read: Stream.Success<ReturnType<typeof recentArtifactsStream>>) => ({
	artifacts: withTaskArtifacts(read.data ?? []),
	isReady: read.isReady,
})
