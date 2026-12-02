import type { OnlineHost } from '@humanlayer/db/tables/online-hosts'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import type { SlashCommand as SharedSlashCommand } from '@humanlayer/ui/components/rich-text-editor.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Stream } from 'effect'

import { getOnlineHostKey } from '@/collections/online-host-key'
import { LAUNCHER_FALLBACK_SLASH_COMMANDS } from '@/components/launcher-v3/prompt/launcher-slash-commands'
import { RESPONSE_SLASH_COMMANDS } from '@/constants/response-slash-commands'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readQueryClient } from '@/effect-ui/query.ui'
import { pathnameStream, pathParamStream, searchParamStream } from '@/effect-ui/router.ui'
import { isTaskDiffEligible } from '@/hooks/diffs/useTaskDiffFiles.ui'
import { resolveAgentSlashCommands } from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import { matchesTaskScope, type TaskScope } from '@/lib/tasks/taskScope'
import { basename, toMs } from '@/minimalist/lib/format'
import { type HostClock, hostClockStream, hostLiveness } from '@/minimalist/lib/host-clock.ui'
import { type Attention, rollupAttention } from '@/minimalist/lib/status'
import type { WorkspaceStatus } from '@/minimalist/lib/workspace-setup.ui'
import type { RiptideApiClient } from '@/orpc/client'
import { projectsV2ListQuery } from '@/queries/projects-v2'

// -- Plain values, from the hooks file this port replaced -----------------------------------------------------------

/** What starts a daemon in the foreground on a host; the offline and no-hosts states offer it. */
export const DAEMON_START_COMMAND = 'npx @humanlayer/cli daemon launch'

export type TaskRow = {
	task: Task
	sessions: Session[]
	latest: Session | null
	attention: Attention
	lastActivity: number
	/** The project or repository it sits under in the sidebar. */
	projectName: string
}

export type ProjectGroup = {
	key: string
	name: string
	projectId: string | null
	tasks: TaskRow[]
	workspaceReadFailed?: boolean
	/** A directory group, or a project you own. The sidebar hides other projects while they hold none of your tasks. */
	mine: boolean
	/** What a hover shows: a directory group's path, or a project's description and repositories. */
	detail?: string
}

/** Mine is what the standard sidebar shows: tasks you own or started a session in. */
export type TaskTreeScope = 'mine' | 'everyone'

function sessionActivity(session: Session): number {
	return Math.max(toMs(session.last_activity_at), toMs(session.updated_at), toMs(session.created_at))
}

type ProjectRow = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

/** A project task waiting on its workspace may be waiting on a setup that failed. */
export function settingUpTaskIds(sessions: readonly Session[]): string[] {
	return [
		...new Set(
			sessions.flatMap((session) =>
				session.status === 'waiting_for_workspace' && session.task_id && !session.archived
					? [session.task_id]
					: [],
			),
		),
	]
}

export type TaskTreeInputs = {
	tasks: readonly Task[]
	sessions: readonly Session[]
	projects: readonly ProjectRow[] | undefined
	archivedProjects: readonly ProjectRow[] | undefined
	projectByTask: ReadonlyMap<string, string | undefined>
	failedWorkspaceTasks: ReadonlySet<string>
	setupFailed: ReadonlySet<string>
	userId: string | undefined
	archived: boolean
	scope: TaskTreeScope
	isReady: boolean
}

/** The task tree, from what the ported tree read. */
export function buildTaskTree({
	tasks,
	sessions,
	projects: projectRows,
	archivedProjects,
	projectByTask,
	failedWorkspaceTasks,
	setupFailed,
	userId,
	archived,
	scope,
	isReady,
}: TaskTreeInputs) {
	const byTask = new Map<string, Session[]>()
	const standalone: Session[] = []
	for (const session of sessions) {
		if (!session.task_id) {
			if (
				session.status !== 'draft' &&
				session.archived === archived &&
				(scope === 'everyone' || session.resource_owner_user_id === userId)
			)
				standalone.push(session)
			continue
		}
		const list = byTask.get(session.task_id) ?? []
		list.push(session)
		byTask.set(session.task_id, list)
	}
	const allProjects = (projectRows ?? []).concat(archivedProjects ?? [])
	const projectNames = new Map(allProjects.map((project) => [project.id, project.name]))
	const projectDetails = new Map(allProjects.map((project) => [project.id, projectDetail(project)]))
	const ownProjects = new Set(
		allProjects.filter((project) => project.resourceOwnerUserId === userId).map((project) => project.id),
	)
	const treeScope: TaskScope = {
		mode: scope === 'mine' ? 'mine' : 'everything',
		selectedUserIds: [],
		currentUserId: userId ?? null,
	}
	const groups = new Map<string, ProjectGroup>()
	for (const task of tasks) {
		const history = byTask.get(task.id) ?? []
		if (
			!matchesTaskScope(
				task,
				history.map((session) => session.created_by),
				treeScope,
			)
		)
			continue
		const taskSessions = (byTask.get(task.id) ?? [])
			.filter((session) => archived || !session.archived)
			.sort((a, b) => sessionActivity(b) - sessionActivity(a))
		const latest = taskSessions[0] ?? null
		const projectId = task.workspace_id ? (projectByTask.get(task.id) ?? null) : task.project_id
		// A directory task in worktrees belongs with the directory it was started from.
		const directory =
			task.workspace_spec?.directory || task.default_working_directory || latest?.working_directory || ''
		const key =
			projectId ??
			(task.workspace_id ? `workspace:${task.workspace_id}` : directory ? `dir:${repoName(directory)}` : 'other')
		let name = directory ? repoName(directory) : 'Other tasks'
		if (projectId) name = projectNames.get(projectId) ?? 'Project'
		else if (task.workspace_id)
			name = failedWorkspaceTasks.has(task.id) ? 'Could not load project' : 'Loading project…'
		const row: TaskRow = {
			task,
			sessions: taskSessions,
			latest,
			attention: setupAttention(
				rollupAttention(taskSessions.map((session) => session.status)),
				setupFailed.has(task.id),
			),
			lastActivity: Math.max(toMs(task.updated_at), latest ? sessionActivity(latest) : 0),
			projectName: name,
		}
		const group = groups.get(key) ?? {
			key,
			name,
			projectId,
			tasks: [],
			workspaceReadFailed: !projectId && failedWorkspaceTasks.has(task.id),
			mine: !projectId || ownProjects.has(projectId),
			detail: projectId ? projectDetails.get(projectId) : directory || undefined,
		}
		group.tasks.push(row)
		groups.set(key, group)
	}
	for (const project of archived ? [] : (projectRows ?? [])) {
		if (!groups.has(project.id))
			groups.set(project.id, {
				key: project.id,
				name: project.name,
				projectId: project.id,
				tasks: [],
				mine: ownProjects.has(project.id),
				detail: projectDetail(project),
			})
	}
	// Projects keep their place by name, so starting work doesn't move them; tasks inside go newest first.
	const sortedGroups = [...groups.values()]
		.map((group) => ({ ...group, tasks: group.tasks.sort((a, b) => b.lastActivity - a.lastActivity) }))
		.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
	return {
		groups: sortedGroups,
		/** Every task, newest first: what ⌥⌘1–6, the palette and new tasks mean by recent. */
		recent: sortedGroups.flatMap((group) => group.tasks).sort((a, b) => b.lastActivity - a.lastActivity),
		standalone: standalone.sort((a, b) => sessionActivity(b) - sessionActivity(a)),
		// Groups come from projects too, so an empty tree means nothing until they load.
		isReady,
	}
}

/** A project's description and repositories, one per line, for its sidebar row's hover. */
function projectDetail(project: {
	name: string
	description: string | null
	repositories: ReadonlyArray<{ repositoryIdentity: string }>
}): string {
	return [
		project.name,
		project.description,
		...project.repositories.map((repository) => repository.repositoryIdentity),
	]
		.filter(Boolean)
		.join('\n')
}

/** A task whose workspace setup failed isn't running: it waits on a retry. */
function setupAttention(attention: Attention, setupFailed: boolean): Attention {
	return setupFailed && attention === 'running' ? 'failed' : attention
}

/**
 * The repository a directory belongs to. Worktrees live under
 * ~/.humanlayer/workspaces/<task>/<repo>, so the repo is the last segment there.
 */
export function repoName(directory: string): string {
	if (!directory) return 'Other'
	const match = directory.match(/\.humanlayer\/workspaces\/[^/]+\/([^/]+)/)
	return match?.[1] ?? basename(directory)
}

/** The branch the task works on: its primary repo's, else its first repo's. Null outside a workspace. */
export function taskBranch(task: Pick<Task, 'workspace_state'> | null): string | null {
	const repos = task?.workspace_state?.repos ?? []
	return (repos.find((repo) => repo.primary) ?? repos[0])?.branch ?? null
}

/**
 * Whether the task has a diff to review and a branch to ship: a project worktree or git sources.
 * A task in a plain directory has neither, so Review, PR, commit and open PR have nothing to act on.
 */
export function canReview(task: Pick<Task, 'workspace_id' | 'workspace_state'>): boolean {
	return isTaskDiffEligible(task.workspace_id ?? null, task.workspace_state ?? null)
}

/** A task's sessions, oldest first. */
export function orderTaskSessions(sessions: Iterable<Session>): Session[] {
	return Array.from(sessions).sort((a, b) => toMs(a.created_at) - toMs(b.created_at) || a.id.localeCompare(b.id))
}

/** The task on screen, from the address and the open session's task. */
export function openTaskIdOf(input: {
	taskId: string | undefined
	sessionTaskId: string | null | undefined
	pathname: string
	searchTask: string | undefined
}): string | undefined {
	return input.taskId ?? input.sessionTaskId ?? (input.pathname === '/' ? input.searchTask : undefined)
}

/** A session's thread, from the rows read; pending approvals and queued messages oldest first. */
export function sessionThreadOf<
	Event,
	Approval extends { created_at: Parameters<typeof toMs>[0] },
	Queued extends { created_at: Parameters<typeof toMs>[0] },
	S,
>(input: {
	session: S | null
	events: Event[]
	approvals: Iterable<Approval>
	queued: Iterable<Queued>
	isReady: boolean
}) {
	return {
		session: input.session,
		events: input.events,
		pendingApprovals: Array.from(input.approvals).sort((a, b) => toMs(a.created_at) - toMs(b.created_at)),
		queued: Array.from(input.queued).sort((a, b) => toMs(a.created_at) - toMs(b.created_at)),
		isReady: input.isReady,
	}
}

/** A synced host row; the sync schema makes the JSON columns optional. */
export type HostRow = Omit<OnlineHost, 'supported_models' | 'coding_agent_usage_limits'> & {
	supported_models?: OnlineHost['supported_models'] | undefined
	coding_agent_usage_limits?: OnlineHost['coding_agent_usage_limits'] | undefined
}

export type HostView = {
	host: HostRow
	name: string
	online: boolean
	stale: boolean
	lastSeen: number
	/** The daemon on the computer running this app. */
	local: boolean
}

/**
 * Online hosts first, then offline ones. In each, this computer's host leads, so the launcher's
 * default (the first online host) is local when it can be. Then online hosts go by name and offline
 * ones by when they were last seen. Online hosts must not sort by `lastSeen`: every heartbeat moves it.
 */
export function compareHosts(
	a: Pick<HostView, 'name' | 'online' | 'lastSeen' | 'local'> & { host: { host_id: string } },
	b: Pick<HostView, 'name' | 'online' | 'lastSeen' | 'local'> & { host: { host_id: string } },
): number {
	if (a.online !== b.online) return Number(b.online) - Number(a.online)
	if (a.local !== b.local) return Number(b.local) - Number(a.local)
	if (a.online) return a.name.localeCompare(b.name) || a.host.host_id.localeCompare(b.host.host_id)
	return b.lastSeen - a.lastSeen
}

/** The user's own hosts as views, online first. */
export function hostViewsOf(
	rows: readonly HostRow[],
	userId: string | undefined,
	clock: HostClock,
	checked: Map<string, CheckedHost> | undefined,
	localHostId: string | null | undefined,
): HostView[] {
	return rows
		.filter((host) => host.user_id === userId)
		.map((host) => toHostView(host, clock, checked, localHostId))
		.sort(compareHosts)
}

export type CheckedHost = { status: HostRow['status']; lastSeen: number }

/** The query the ported hosts run after a wake, to read the API's own view of them. */
export function resumeCheckOptions(client: RiptideApiClient, resumedAt: number) {
	return {
		queryKey: ['minimalist-host-resume-check', resumedAt],
		queryFn: async () => {
			const { rows } = await client.sync.v2.onlineHosts({})
			return new Map(
				rows.map((row): [string, CheckedHost] => [
					getOnlineHostKey(row),
					{ status: row.status, lastSeen: toMs(row.last_seen) },
				]),
			)
		},
		enabled: resumedAt > 0,
		refetchInterval: () => (Date.now() - resumedAt < RESUME_CHECK_MS ? RESUME_CHECK_EVERY_MS : false),
		retry: false as const,
	}
}

const RESUME_CHECK_MS = 60_000
const RESUME_CHECK_EVERY_MS = 5_000

export function toHostView(
	host: HostRow,
	clock: HostClock,
	checked: Map<string, CheckedHost> | undefined,
	localHostId: string | null | undefined,
): HostView {
	const synced = { status: host.status, lastSeen: toMs(host.last_seen) }
	const fresh = checked?.get(getOnlineHostKey(host))
	const { status, lastSeen } = fresh && fresh.lastSeen > synced.lastSeen ? fresh : synced
	return {
		host,
		name: host.host_name || host.host_id.slice(0, 8),
		...hostLiveness(status, lastSeen, clock),
		lastSeen,
		local: host.host_id === localHostId,
	}
}

/**
 * Recent directories as you picked them: a directory task in worktrees counts as the directory
 * it was started from, and other worktree paths are left out. Exported for tests.
 */
export function recentSourceDirectories(
	recent: readonly string[],
	tasks: readonly Pick<Task, 'default_working_directory' | 'workspace_spec'>[],
): string[] {
	const sources = new Map<string, string>()
	for (const task of tasks)
		if (task.workspace_spec && task.default_working_directory)
			sources.set(task.default_working_directory, task.workspace_spec.directory)
	const directories = recent
		.map((dir) => sources.get(dir) ?? dir)
		.filter((dir) => !dir.includes('/.humanlayer/workspaces/'))
	return [...new Set(directories)]
}

export type SlashCommand = SharedSlashCommand & { kind: 'command' | 'skill' }

const bundledCommandsByName = new Map(RESPONSE_SLASH_COMMANDS.map((command) => [command.name.toLowerCase(), command]))

/** Marks each command as a skill or a command, and restores a bundled alias's canonical insert text. */
export function withSlashCommandKinds(commands: SharedSlashCommand[]): SlashCommand[] {
	return commands.map((command) => ({
		...command,
		// Discovery reports names without alias metadata. Keep the bundled alias's canonical target.
		insertText: command.insertText ?? bundledCommandsByName.get(command.name.toLowerCase())?.insertText,
		kind: /^\/(rpi|hl):/i.test(command.name) ? 'skill' : 'command',
	}))
}

export type RecentArtifact = TaskArtifact & { task_id: string }

/** The artifact rows that belong to a task. */
export function withTaskArtifacts<Row extends { task_id: string | null }>(
	rows: readonly Row[],
): Array<Row & { task_id: string }> {
	return rows.flatMap((row) => (row.task_id ? [{ ...row, task_id: row.task_id }] : []))
}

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
