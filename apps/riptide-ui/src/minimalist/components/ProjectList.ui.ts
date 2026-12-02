import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Folder, FolderOpen, GitBranch, Ellipsis, Plus, SquarePen } from 'lucide'
import { toast } from 'sonner'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { hrefOf, navigate, searchParamStream } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { Menu, MenuItem } from '@/minimalist/components/Menu.ui'
import { TaskItem } from '@/minimalist/components/TaskItem.ui'
import {
	allSessionsStream,
	archivedProjectsStream,
	buildTaskTree,
	openTaskIdFromRoute,
	type OpenTaskRoute,
	openTaskRouteStream,
	type ProjectGroup,
	projectsStream,
	repoName,
	sessionOf,
	sessionStream,
	settingUpTaskIds,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { formatAge, toMs } from '@/minimalist/lib/format'
import { sessionName } from '@/minimalist/lib/session-name'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

export const TASKS_PER_PROJECT = 5
export const STANDALONE_SESSIONS = 8

/** A HumanLayer project, including one whose workspace is still loading; the rest group by directory. */
export function isProject(group: ProjectGroup): boolean {
	return group.projectId !== null || group.key.startsWith('workspace:')
}

/** Someone else's project, listed because it holds one of your tasks. */
export function isShared(group: ProjectGroup): boolean {
	return group.projectId !== null && !group.mine
}

export const COLLAPSED_KEY = 'hl-min-collapsed-projects'

export function readCollapsed(): string[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
		return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : []
	} catch {
		return []
	}
}

/** Home, preset to this project, or to the directory its latest task ran in. */
export function newTaskSearch(group: ProjectGroup): { project?: string; dir?: string } {
	if (group.projectId) return { project: group.projectId }
	const latest = group.tasks[0]
	const dir = latest?.task.default_working_directory ?? latest?.latest?.working_directory
	return dir ? { dir } : {}
}

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type OpenSessionRead = Stream.Success<ReturnType<typeof sessionStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']

const NO_FAILED_SETUPS: ReadonlySet<string> = new Set()

const NO_WORKSPACE_PROJECTS: WorkspaceProjects = { projectByTask: new Map(), failedWorkspaceTasks: new Set() }

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

// The router's `<Link>` marks the page you are on (or under) active: a path counts when it is the link's or below it.
const isActivePath = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`)

type NewTaskSearch = { readonly project?: string; readonly dir?: string }

// Home is active for a link that names no search, or names the one the address holds.
const isActiveNewTask = (pathname: string, search: NewTaskSearch, home: { project?: string; dir?: string }) =>
	pathname === '/' &&
	(search.project === undefined || search.project === home.project) &&
	(search.dir === undefined || search.dir === home.dir)

// -- Commands ----------------------------------------------------------------------------------------------------------

const GoToAddProject = Command.make('app/minimalist/GoToAddProject', {}, () =>
	navigate({ to: '/settings/projects/new' }).pipe(Effect.as(Component.noop)),
)

const GoToProjectSettings = Command.make('app/minimalist/GoToProjectSettings', {}, () =>
	navigate({ to: '/settings/projects' }).pipe(Effect.as(Component.noop)),
)

const GoToSession = Command.make(
	'app/minimalist/GoToProjectListSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => navigate({ to: '/sessions/$sessionId', params: { sessionId } }).pipe(Effect.as(Component.noop)),
)

const GoToNewTask = Command.make(
	'app/minimalist/GoToNewTaskInProject',
	{ args: { project: Schema.optional(Schema.String), dir: Schema.optional(Schema.String) } },
	({ project, dir }) =>
		navigate({
			to: '/',
			search: project === undefined ? (dir === undefined ? {} : { dir }) : { project },
		}).pipe(Effect.as(Component.noop)),
)

const newTaskCommand = (search: NewTaskSearch) => GoToNewTask.make({ project: search.project, dir: search.dir })

// Collapsed projects stay collapsed across reloads on this device.
const StoreCollapsed = Command.make(
	'app/minimalist/StoreCollapsedProject',
	{ args: { key: Schema.String, collapsed: Schema.Boolean } },
	({ key, collapsed }) =>
		Effect.sync(() => {
			const others = readCollapsed().filter((entry) => entry !== key)
			try {
				localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed ? [...others, key] : others))
			} catch {
				// Storage is blocked; the project still toggles until reload.
			}
			return Component.noop
		}),
)

// Both outcomes toast through Sonner, which `SonnerToastBridge` forwards to the minimalist toast, so the Undo outlives the menu.
const archiveProject = async (projectId: string, name: string, archived: boolean): Promise<void> => {
	try {
		await readApi().client.projects.v2.archive({ projectId, archived })
	} catch {
		toast(`Could not ${archived ? 'archive' : 'unarchive'} ${name}. Try again.`)
		return
	}
	toast(archived ? `${name} archived` : `${name} unarchived`, {
		action: { label: 'Undo', onClick: () => void archiveProject(projectId, name, !archived) },
	})
}

// -- The mark in front of a project ------------------------------------------------------------------------------------

// An open or closed folder; projects carry a branch mark in the corner so they read apart from directories, and projects
// shared with you are blue.
const ProjectIcon = <Msg>(
	h: Html.H<Msg>,
	input: { readonly project: boolean; readonly shared: boolean; readonly open: boolean },
) =>
	h.span
		.class(`proj-icon${input.project ? ' project' : ''}${input.shared ? ' shared' : ''}`)
		.children(
			input.open
				? Icon(h, 'FolderOpen', FolderOpen, { class: 'i', strokeWidth: 1.6 })
				: Icon(h, 'Folder', Folder, { class: 'i', strokeWidth: 1.6 }),
			input.project ? Icon(h, 'GitBranch', GitBranch, { class: 'proj-badge', strokeWidth: 2.4 }) : null,
		)

const SkeletonRows = <Msg>(h: Html.H<Msg>) => [
	h.div.key('skeleton-1').class('skeleton'),
	h.div.key('skeleton-2').class('skeleton'),
	h.div.key('skeleton-3').class('skeleton'),
]

// -- Retry -------------------------------------------------------------------------------------------------------------

const ProjectRetryMessage = UiSchema.TaggedEnum({
	ChangedFetching: { fetching: Schema.Boolean },
	ClickedRetry: {},
})

const RetryProjectWorkspace = Command.make(
	'app/minimalist/RetryProjectWorkspace',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		Effect.promise(() => {
			const { queryKey } = readApi().queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId } })
			return readQueryClient().refetchQueries({ queryKey, exact: true })
		}).pipe(Effect.as(Component.noop)),
)

/** A project whose workspace could not be read: Retry reads it again. */
const ProjectRetry = Html.component({
	name: 'MinimalistProjectRetry',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({ fetching: Schema.Boolean }),
	message: ProjectRetryMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ fetching: false }),
	update: {
		ChangedFetching: ($, { fetching }) => $.evolve({ fetching }),
		ClickedRetry: ($) => $.run(RetryProjectWorkspace.make({ taskId: $.props.taskId })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('status', [props.taskId], ([taskId]) =>
			apiQueryStream((api) =>
				api.queryClient.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
			).pipe(Stream.map((query) => ProjectRetryMessage.ChangedFetching({ fetching: query.isFetching }))),
		),
	],
	view: (h, { fetching }) =>
		h.button
			.attrs({ type: 'button', 'aria-label': 'Retry loading project' })
			.class('linkbtn')
			.disabled(fetching)
			.on('click', ProjectRetryMessage.ClickedRetry())
			.children('Retry'),
})

// -- A project's menu --------------------------------------------------------------------------------------------------

const ProjectMenuMessage = UiSchema.TaggedEnum({
	ClickedMore: {},
	RequestedCloseMenu: {},
	PickedNewTask: {},
	PickedEdit: {},
	PickedArchive: {},
	SettledArchive: {},
})

const ArchiveProject = Command.make(
	'app/minimalist/ArchiveProject',
	{ args: { projectId: Schema.String, name: Schema.String } },
	({ projectId, name }) =>
		Effect.promise(() => archiveProject(projectId, name, true)).pipe(
			Effect.as(ProjectMenuMessage.SettledArchive()),
		),
)

/** New task, edit, archive. Directory groups have no project to edit or archive. */
const ProjectMenu = Html.component({
	name: 'MinimalistProjectMenu',
	props: Schema.Struct({ group: opaque<ProjectGroup>() }),
	model: Schema.Struct({ open: Schema.Boolean, archiving: Schema.Boolean }),
	message: ProjectMenuMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ open: false, archiving: false }),
	update: {
		ClickedMore: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedNewTask: ($) =>
			$.evolve({ open: false })
				.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow())
				.run(newTaskCommand(newTaskSearch($.props.group))),
		PickedEdit: ($) =>
			($.props.group.projectId ?? null) === null
				? $.model
				: $.evolve({ open: false }).run(GoToProjectSettings.make({})),
		PickedArchive: ($) => {
			const { projectId, name } = $.props.group
			if (!projectId || $.model.archiving) {
				return $.model
			}
			return $.evolve({ open: false, archiving: true }).run(ArchiveProject.make({ projectId, name }))
		},
		SettledArchive: ($) => $.evolve({ archiving: false }),
	},
	view: (h, { open }) => {
		const { group } = h.props
		const anchorId = h.id('more')
		// The wrapper is `display: contents`: React drew the button and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({ type: 'button', id: anchorId, title: 'More', 'aria-label': `More for ${group.name}` })
				.on('click', ProjectMenuMessage.ClickedMore())
				.children(Icon(h, 'MoreHorizontal', Ellipsis, { class: 'i sm', strokeWidth: 1.6 })),
			Menu(h, {
				props: { anchorId, open, placement: 'below-end', width: 220 },
				onEmit: { RequestedClose: () => ProjectMenuMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuItem(h, { label: 'New task in project', onSelect: ProjectMenuMessage.PickedNewTask() }).key(
							'new-task',
						),
						group.projectId
							? MenuItem(h, { label: 'Edit project', onSelect: ProjectMenuMessage.PickedEdit() }).key(
									'edit',
								)
							: null,
						group.projectId
							? MenuItem(h, {
									label: 'Archive project',
									detail: 'Workspaces on your hosts are kept',
									onSelect: ProjectMenuMessage.PickedArchive(),
								}).key('archive')
							: null,
					],
				},
			}),
		)
	},
})

// -- A project and its tasks -------------------------------------------------------------------------------------------

const ProjectSectionMessage = UiSchema.TaggedEnum({
	ToggledCollapsed: {},
	RevealedSelected: {},
	ToggledShowAll: {},
	ClickedNewTaskLink: {},
})

const ProjectSectionProps = Schema.Struct({
	group: opaque<ProjectGroup>(),
	selected: Schema.Boolean,
	selectedTaskId: Schema.optional(Schema.String),
	// The address the New task link compares itself with, for its active mark.
	pathname: Schema.String,
	homeProject: Schema.optional(Schema.String),
	homeDir: Schema.optional(Schema.String),
})

/**
 * A project row, its latest tasks and a "Show more" button. A project that holds the open task reveals itself.
 *   ProjectSection(h, { key: group.key, props: { group, selected, selectedTaskId, pathname, homeProject, homeDir } })
 */
const ProjectSection = Html.component({
	name: 'MinimalistProjectSection',
	props: ProjectSectionProps,
	model: Schema.Struct({ collapsed: Schema.Boolean, showAll: Schema.Boolean }),
	message: ProjectSectionMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: ({ props }) => ({ collapsed: readCollapsed().includes(props.group.key), showAll: false }),
	update: {
		ToggledCollapsed: ($) =>
			$.evolve({ collapsed: (collapsed) => !collapsed }).run(
				StoreCollapsed.make({ key: $.props.group.key, collapsed: !$.model.collapsed }),
			),
		RevealedSelected: ($) =>
			$.evolve({ collapsed: false, showAll: true }).run(
				StoreCollapsed.make({ key: $.props.group.key, collapsed: false }),
			),
		ToggledShowAll: ($) => $.evolve({ showAll: (showAll) => !showAll }),
		ClickedNewTaskLink: ($) =>
			$.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(
				newTaskCommand(newTaskSearch($.props.group)),
			),
	},
	subscriptions: ({ props }) => {
		const containsSelected = props.group.tasks.some((row) => row.task.id === props.selectedTaskId)
		return [
			// The effect ran after each render in which the open task, or whether this project holds it, changed.
			Subscription.make('reveal-selected', [containsSelected, props.selectedTaskId ?? null], ([contains]) =>
				contains ? Stream.make(ProjectSectionMessage.RevealedSelected()) : Stream.empty,
			),
		]
	},
	view: (h, { collapsed, showAll }) => {
		const { group, selected, selectedTaskId, pathname, homeProject, homeDir } = h.props
		const visible = showAll ? group.tasks : group.tasks.slice(0, TASKS_PER_PROJECT)
		const search = newTaskSearch(group)
		const shared = isShared(group)
		const newTaskActive = isActiveNewTask(pathname, search, { project: homeProject, dir: homeDir })
		return h.div.children(
			h.div.class(`row proj${selected ? ' sel' : ''}`).children(
				h.button
					.attrs({
						type: 'button',
						'aria-expanded': String(!collapsed),
						title: shared ? `${group.detail ?? group.name}\nShared with you` : (group.detail ?? group.name),
					})
					.class('proj-toggle')
					.on('click', ProjectSectionMessage.ToggledCollapsed())
					.children(
						ProjectIcon(h, { project: isProject(group), shared, open: !collapsed }),
						h.span.class('t').children(group.name),
					),
				h.span.class('acts').children(
					h.a
						.key('new-task')
						.attr('href', hrefOf({ to: '/', search }))
						.attr('data-status', newTaskActive ? 'active' : undefined)
						.attr('aria-current', newTaskActive ? 'page' : undefined)
						.attrs({ title: `New task in ${group.name}`, 'aria-label': `New task in ${group.name}` })
						.on(
							'click',
							(click) =>
								isPlainLeftClick(click) ? ProjectSectionMessage.ClickedNewTaskLink() : undefined,
							{ preventDefault: true },
						)
						.children(Icon(h, 'SquarePen', SquarePen, { class: 'i sm', strokeWidth: 1.6 })),
					group.workspaceReadFailed && group.tasks[0]
						? ProjectRetry(h, { key: 'retry', props: { taskId: group.tasks[0].task.id } })
						: ProjectMenu(h, { key: 'menu', props: { group } }),
				),
			),
			collapsed
				? null
				: visible.map((row) =>
						TaskItem(h, { key: row.task.id, props: { row, selected: row.task.id === selectedTaskId } }),
					),
			!collapsed && group.tasks.length > TASKS_PER_PROJECT
				? h.button
						.key('more')
						.attr('type', 'button')
						.class('row more')
						.on('click', ProjectSectionMessage.ToggledShowAll())
						.children(showAll ? 'Show less' : 'Show more')
				: null,
		)
	},
})

// -- The list ----------------------------------------------------------------------------------------------------------

const ProjectListMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedRoute: { route: opaque<OpenTaskRoute>() },
	ChangedOpenSession: { read: opaque<OpenSessionRead>() },
	ChangedHomeProject: { project: Schema.UndefinedOr(Schema.String) },
	ChangedHomeDir: { dir: Schema.UndefinedOr(Schema.String) },
	ClickedAddProject: {},
	ClickedSession: { sessionId: Schema.String },
})

/**
 * The sidebar's default view: each project with its latest tasks, then sessions outside any task. Other people's
 * projects show only while they hold one of your tasks. Draw it under a `UiProvider`:
 *   ProjectList(h, { props: {} })
 */
export const ProjectList = Html.component({
	name: 'MinimalistProjectList',
	props: Schema.Struct({}),
	model: Schema.Struct({
		tasks: opaque<TasksRead>(),
		sessions: opaque<SessionsRead>(),
		projects: opaque<ProjectRows>(),
		projectsPending: Schema.Boolean,
		archivedProjects: opaque<ArchivedProjectRows | undefined>(),
		workspaceProjects: opaque<WorkspaceProjects>(),
		failedSetups: opaque<ReadonlySet<string>>(),
		userId: Schema.UndefinedOr(Schema.String),
		route: opaque<OpenTaskRoute>(),
		openSession: opaque<OpenSessionRead>(),
		homeProject: Schema.UndefinedOr(Schema.String),
		homeDir: Schema.UndefinedOr(Schema.String),
	}),
	message: ProjectListMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({
		tasks: pending(noLiveQueryRead()),
		sessions: pending(noLiveQueryRead()),
		projects: undefined,
		projectsPending: true,
		archivedProjects: undefined,
		workspaceProjects: NO_WORKSPACE_PROJECTS,
		failedSetups: NO_FAILED_SETUPS,
		userId: undefined,
		route: { taskId: undefined, sessionId: undefined, searchTask: undefined, pathname: '' },
		openSession: noLiveQueryRead(),
		homeProject: undefined,
		homeDir: undefined,
	}),
	update: {
		ChangedTasks: ($, { read }) => $.evolve({ tasks: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedProjects: ($, { projects, pending: projectsPending }) => $.evolve({ projects, projectsPending }),
		ChangedArchivedProjects: ($, { projects }) => $.evolve({ archivedProjects: projects }),
		ChangedWorkspaceProjects: ($, { projects }) => $.evolve({ workspaceProjects: projects }),
		ChangedFailedSetups: ($, { failed }) => $.evolve({ failedSetups: failed }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedRoute: ($, { route }) => $.evolve({ route }),
		ChangedOpenSession: ($, { read }) => $.evolve({ openSession: read }),
		ChangedHomeProject: ($, { project }) => $.evolve({ homeProject: project }),
		ChangedHomeDir: ($, { dir }) => $.evolve({ homeDir: dir }),
		ClickedAddProject: ($) => $.run(GoToAddProject.make({})),
		ClickedSession: ($, { sessionId }) =>
			$.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(GoToSession.make({ sessionId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => ProjectListMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => ProjectListMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					ProjectListMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) => ProjectListMessage.ChangedArchivedProjects({ projects: query.data?.projects })),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => ProjectListMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(Stream.map((failed) => ProjectListMessage.ChangedFailedSetups({ failed }))),
		),
		Subscription.make(
			'user',
			browserAuthStream().pipe(
				Stream.map((auth) => auth.user?.id),
				Stream.changes,
				Stream.map((userId) => ProjectListMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'route',
			openTaskRouteStream().pipe(Stream.map((route) => ProjectListMessage.ChangedRoute({ route }))),
		),
		Subscription.make(
			'open-session',
			[model.route.taskId ? null : (model.route.sessionId ?? null)],
			([sessionId]) =>
				sessionStream(sessionId).pipe(Stream.map((read) => ProjectListMessage.ChangedOpenSession({ read }))),
		),
		Subscription.make(
			'home-project',
			searchParamStream('project').pipe(
				Stream.map((project) => ProjectListMessage.ChangedHomeProject({ project: stringOrUndefined(project) })),
			),
		),
		Subscription.make(
			'home-dir',
			searchParamStream('dir').pipe(
				Stream.map((dir) => ProjectListMessage.ChangedHomeDir({ dir: stringOrUndefined(dir) })),
			),
		),
	],
	view: (h, model) => {
		const tree = buildTaskTree({
			tasks: model.tasks.data ?? [],
			sessions: model.sessions.data ?? [],
			projects: model.projects,
			archivedProjects: model.archivedProjects,
			projectByTask: model.workspaceProjects.projectByTask,
			failedWorkspaceTasks: model.workspaceProjects.failedWorkspaceTasks,
			setupFailed: model.failedSetups,
			userId: model.userId,
			archived: false,
			scope: 'mine',
			isReady: model.tasks.isReady && model.sessions.isReady && !model.projectsPending,
		})
		const { standalone, isReady } = tree
		const groups = tree.groups.filter((group) => group.mine || group.tasks.length > 0)
		const { pathname } = model.route
		const openTaskId = openTaskIdFromRoute(model.route, sessionOf(model.openSession)?.task_id)
		// On the home screen, the project the composer will launch into
		const selectedProject =
			pathname === '/' ? (model.homeProject ?? (model.homeDir ? `dir:${repoName(model.homeDir)}` : null)) : null
		const addProjectActive = isActivePath(pathname, '/settings/projects/new')
		const addProjectLink = () =>
			h.a
				.attr('href', hrefOf({ to: '/settings/projects/new' }))
				.attr('data-status', addProjectActive ? 'active' : undefined)
				.attr('aria-current', addProjectActive ? 'page' : undefined)
				.on(
					'click',
					(click) => (isPlainLeftClick(click) ? ProjectListMessage.ClickedAddProject() : undefined),
					{
						preventDefault: true,
					},
				)
		return h.div.style({ display: 'contents' }).children(
			h.div
				.key('projects-label')
				.class('section')
				.children(
					'Projects',
					h.span.class('sp'),
					addProjectLink()
						.class('section-act')
						.attrs({ title: 'Add project', 'aria-label': 'Add project' })
						.children(Icon(h, 'Plus', Plus, { class: 'i sm', strokeWidth: 1.6 })),
				),
			isReady ? null : SkeletonRows(h),
			isReady && groups.length === 0
				? h.div
						.key('empty')
						.class('empty')
						.children('Add a project to start. ', addProjectLink().children('Add project'))
				: null,
			groups.map((group) =>
				ProjectSection(h, {
					key: group.key,
					props: {
						group,
						selected: group.key === selectedProject,
						selectedTaskId: openTaskId,
						pathname,
						homeProject: model.homeProject,
						homeDir: model.homeDir,
					},
				}),
			),
			standalone.length > 0 ? h.div.key('sessions-label').class('section').children('Sessions') : null,
			standalone.slice(0, STANDALONE_SESSIONS).map((session) => {
				const to = `/sessions/${session.id}`
				const active = isActivePath(pathname, to)
				return h.a
					.key(session.id)
					.attr('href', hrefOf({ to: '/sessions/$sessionId', params: { sessionId: session.id } }))
					.class(`row child session ${session.id === model.route.sessionId ? 'sel' : ''}`)
					.attr('data-status', active ? 'active' : undefined)
					.attr('aria-current', active ? 'page' : undefined)
					.on(
						'click',
						(click) =>
							isPlainLeftClick(click)
								? ProjectListMessage.ClickedSession({ sessionId: session.id })
								: undefined,
						{ preventDefault: true },
					)
					.children(
						h.span.class('t').children(sessionName(session)),
						h.span.class('meta rowmeta').children(formatAge(toMs(session.last_activity_at))),
					)
			}),
		)
	},
})
