import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { assignColumn, KANBAN_COLUMN_DEFS } from '@/lib/kanban/columnEngine'
import { GoToTask } from '@/minimalist/components/AttentionList.ui'
import { WiredUserAvatar } from '@/minimalist/components/Avatar.ui'
import { Segmented } from '@/minimalist/components/SettingsControls.ui'
import { TaskMark } from '@/minimalist/components/TaskItem.ui'
import { buildTaskTree, settingUpTaskIds, type TaskRow, type TaskTreeScope } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	projectsStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { statusText } from '@/minimalist/lib/status'
import { taskUnreadStream } from '@/minimalist/lib/use-unread.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']

const SCOPES: Array<{ value: TaskTreeScope; label: string }> = [
	{ value: 'mine', label: 'Mine' },
	{ value: 'everyone', label: 'Everyone' },
]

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

const GoHome = Command.make('app/minimalist/GoHomeFromBoard', {}, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

// -- One card ----------------------------------------------------------------------------------------------------------

export const BoardCardEvents = UiSchema.TaggedEnum({ RequestedCloseSidebarOnNarrow: {} })

const BoardCardMessage = UiSchema.TaggedEnum({
	ChangedUnread: { unread: Schema.Boolean },
	ClickedCard: {},
})

/**
 * A task on the board: its name, state mark and owner. A click opens the task and asks the page to close a narrow sidebar.
 *   BoardCard(h, { key: row.task.id, props: { row }, onEmit: { RequestedCloseSidebarOnNarrow: () => ... } })
 */
export const BoardCard = Html.component({
	name: 'MinimalistBoardCard',
	props: Schema.Struct({ row: opaque<TaskRow>() }),
	model: Schema.Struct({ unread: Schema.Boolean }),
	message: BoardCardMessage,
	events: BoardCardEvents,
}).make({
	init: () => ({ unread: false }),
	update: {
		ChangedUnread: ($, { unread }) => $.evolve({ unread }),
		ClickedCard: ($) =>
			$.emit(BoardCardEvents.RequestedCloseSidebarOnNarrow()).run(GoToTask.make({ taskId: $.props.row.task.id })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('unread', [props.row.sessions.map((session) => session.id).join(',')], ([idsKey]) =>
			taskUnreadStream(idsKey).pipe(Stream.map((unread) => BoardCardMessage.ChangedUnread({ unread }))),
		),
	],
	view: (h, { unread }) => {
		const { row } = h.props
		const status = statusText(row, unread)
		return h.a
			.attr('href', hrefOf({ to: '/tasks/$taskId', params: { taskId: row.task.id } }))
			.class(`board-card${unread ? ' unread' : ''}`)
			.attr('title', row.task.name)
			.on('click', (click) => (isPlainLeftClick(click) ? BoardCardMessage.ClickedCard() : undefined), {
				preventDefault: true,
			})
			.children(
				h.span.class('board-card-name').children(row.task.name),
				status ? h.span.class('sr-only').children(', ', status) : null,
				h.span.class('board-card-meta').children(
					h.span.class('ell').children(row.projectName),
					h.span.class('sp'),
					WiredUserAvatar(h, { props: { userId: row.task.resource_owner_user_id, size: 18 } }),
					h.span
						.class('rowmeta')
						.attr('aria-hidden', 'true')
						.children(TaskMark(h, { props: { row, unread, selected: false } })),
				),
			)
	},
})

// -- The page ----------------------------------------------------------------------------------------------------------

export const BoardPageEvents = UiSchema.TaggedEnum({ RequestedCloseSidebarOnNarrow: {} })

const ScopeSchema = Schema.Literals(['mine', 'everyone'])

export const BoardPageMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	PickedScope: { scope: ScopeSchema },
	ClickedNewTask: {},
	RequestedCloseSidebarOnNarrowCard: {},
})

/**
 * Tasks as a board, one column per RPI phase, placed the same way as the standard board. A click on a card asks for a
 * narrow sidebar to close (`RequestedCloseSidebarOnNarrow`).
 *   BoardPage(h, { props: {}, onEmit: { RequestedCloseSidebarOnNarrow: () => ... } })
 */
export const BoardPage = Html.component({
	name: 'MinimalistBoardPage',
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
		scope: ScopeSchema,
	}),
	message: BoardPageMessage,
	events: BoardPageEvents,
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
		scope: 'everyone',
	}),
	update: {
		ChangedTasks: ($, { read }) => $.evolve({ tasks: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedProjects: ($, { projects, pending: projectsPending }) => $.evolve({ projects, projectsPending }),
		ChangedArchivedProjects: ($, { projects }) => $.evolve({ archivedProjects: projects }),
		ChangedWorkspaceProjects: ($, { projects }) => $.evolve({ workspaceProjects: projects }),
		ChangedFailedSetups: ($, { failed }) => $.evolve({ failedSetups: failed }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		PickedScope: ($, { scope }) => $.evolve({ scope }),
		ClickedNewTask: ($) => $.run(GoHome.make({})),
		RequestedCloseSidebarOnNarrowCard: ($) => $.emit(BoardPageEvents.RequestedCloseSidebarOnNarrow()),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => BoardPageMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => BoardPageMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					BoardPageMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) => BoardPageMessage.ChangedArchivedProjects({ projects: query.data?.projects })),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => BoardPageMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(Stream.map((failed) => BoardPageMessage.ChangedFailedSetups({ failed }))),
		),
		Subscription.make(
			'user',
			browserAuthStream().pipe(
				Stream.map((auth) => auth.user?.id),
				Stream.changes,
				Stream.map((userId) => BoardPageMessage.ChangedUserId({ userId })),
			),
		),
	],
	view: (h, model) => {
		const { scope } = model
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
			scope,
			isReady: model.tasks.isReady && model.sessions.isReady && !model.projectsPending,
		})
		const rows = tree.recent
		const columns = KANBAN_COLUMN_DEFS.map((column) => ({ ...column, rows: [] as TaskRow[] }))
		const byId = new Map(columns.map((column) => [column.id, column]))
		for (const row of rows) {
			const id = assignColumn(
				row.task,
				row.sessions.map((session) => ({
					archived: session.archived,
					labels: session.labels,
					last_activity_at: session.last_activity_at,
				})),
			)
			byId.get(id)?.rows.push(row)
		}
		return h.main.class('main board').children(
			h.div.class('titlebar').children(
				h.span.class('title').children('Board'),
				h.span.class('sp'),
				Segmented(h, {
					label: 'Show',
					value: scope,
					options: SCOPES,
					onChange: (value) => BoardPageMessage.PickedScope({ scope: value }),
				}),
			),
			tree.isReady && rows.length === 0
				? h.div.class('hero').children(
						h.h1.class('status').children(scope === 'mine' ? 'No tasks of yours yet' : 'No tasks yet'),
						h.a
							.attr('href', hrefOf({ to: '/' }))
							.class('btn')
							.on(
								'click',
								(click) => (isPlainLeftClick(click) ? BoardPageMessage.ClickedNewTask() : undefined),
								{ preventDefault: true },
							)
							.children('New task'),
					)
				: h.div.class('board-columns').children(
						columns.map((column) =>
							h.section
								.key(column.id)
								.class('board-column')
								.attr('aria-label', column.title)
								.children(
									h.div
										.class('section')
										.children(
											column.title,
											h.span.class('meta').children(String(column.rows.length)),
										),
									h.div.class('board-cards').children(
										column.rows.map((row) =>
											BoardCard(h, {
												key: row.task.id,
												props: { row },
												onEmit: {
													RequestedCloseSidebarOnNarrow: () =>
														BoardPageMessage.RequestedCloseSidebarOnNarrowCard(),
												},
											}),
										),
									),
								),
						),
					),
		)
	},
})
