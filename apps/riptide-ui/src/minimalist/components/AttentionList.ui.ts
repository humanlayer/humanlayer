import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Check, MessageCircle, MessageSquareDiff, Reply, Users, X } from 'lucide'

import { notificationRowView } from '@/components/notifications/notification-row-view'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import type { NotificationKind, NotificationRow } from '@/lib/notifications/notification-row'
import { attentionSections } from '@/minimalist/lib/attention'
import { buildTaskTree, settingUpTaskIds, type TaskRow } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	type OpenTaskRoute,
	openTaskIdFromRoute,
	openTaskRouteStream,
	projectsStream,
	sessionOf,
	sessionStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { dismissNotification } from '@/minimalist/lib/inbox'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type OpenSessionRead = Stream.Success<ReturnType<typeof sessionStream>>
type ProjectRows = Stream.Success<ReturnType<typeof projectsStream>>['data']
type ArchivedProjectRows = NonNullable<Stream.Success<ReturnType<typeof archivedProjectsStream>>['data']>['projects']

const NO_FAILED_SETUPS: ReadonlySet<string> = new Set()

const NO_WORKSPACE_PROJECTS: WorkspaceProjects = { projectByTask: new Map(), failedWorkspaceTasks: new Set() }

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

const silent = () => Component.noop

const ListRef = Html.ref('AttentionList.list', 'div')
const RowButton = Html.ref('AttentionList.row', 'button')

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
	)

const markIcon = <Msg>(h: Html.H<Msg>, name: string, node: Parameters<typeof Icon>[2]) =>
	Icon(h, name, node, { class: 'i sm', strokeWidth: 1.6 })

const NotificationMark = <Msg>(h: Html.H<Msg>, input: { readonly kind: NotificationKind }) => {
	switch (input.kind) {
		case 'approval':
			return h.span.class('dot warn').attrs({ 'aria-hidden': 'true' })
		case 'ready_for_input':
			return h.span.class('dot').attrs({ 'aria-hidden': 'true' })
		case 'session_failed':
		case 'workspace_setup_failed':
			return h.span.class('dot err').attrs({ 'aria-hidden': 'true' })
		case 'prompt_invite':
			return markIcon(h, 'Users', Users)
		case 'artifact_comment':
			return markIcon(h, 'MessageCircle', MessageCircle)
		case 'thread_reply':
			return markIcon(h, 'Reply', Reply)
		case 'diff_comment':
			return markIcon(h, 'MessageSquareDiff', MessageSquareDiff)
	}
}

// -- The task overview under the notifications -----------------------------------------------------------------------

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const taskLinkOptions = (taskId: string) => ({ to: '/tasks/$taskId', params: { taskId } }) as const

export const GoToTask = Command.make('app/minimalist/GoToTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate(taskLinkOptions(taskId)).pipe(Effect.as(Component.noop)),
)

export const TaskOverviewEvents = UiSchema.TaggedEnum({ RequestedCloseSidebarOnNarrow: {} })

export const TaskOverviewMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedRoute: { route: opaque<OpenTaskRoute>() },
	ChangedOpenSession: { read: opaque<OpenSessionRead>() },
	ClickedTaskLink: { taskId: Schema.String },
})

type LinkClick = {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}

// The row's task link: the router's `<Link>` marks the page you are on (or under) active.
const AttentionRow = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly taskId: string
		readonly selected: boolean
		readonly pathname: string
		readonly className?: string | undefined
		readonly onClick: (click: LinkClick) => Msg | undefined
		readonly children: C
	},
) => {
	const to = `/tasks/${input.taskId}`
	const active = input.pathname === to || input.pathname.startsWith(`${to}/`)
	const base = `row${input.selected ? ' sel' : ''}${input.className ? ` ${input.className}` : ''}`
	return h.a
		.key(input.taskId)
		.attr('href', hrefOf(taskLinkOptions(input.taskId)))
		.class(active ? `${base} active` : base)
		.attr('data-status', active ? 'active' : undefined)
		.attr('aria-current', active ? 'page' : undefined)
		.on('click', input.onClick, { preventDefault: true })
		.children(input.children)
}

/** Running tasks, then what finished today: the task overview below the notifications. */
export const TaskOverview = Html.component({
	name: 'MinimalistTaskOverview',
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
	}),
	message: TaskOverviewMessage,
	events: TaskOverviewEvents,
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
		ClickedTaskLink: ($, { taskId }) =>
			$.emit(TaskOverviewEvents.RequestedCloseSidebarOnNarrow()).run(GoToTask.make({ taskId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => TaskOverviewMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => TaskOverviewMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					TaskOverviewMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) => TaskOverviewMessage.ChangedArchivedProjects({ projects: query.data?.projects })),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => TaskOverviewMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(Stream.map((failed) => TaskOverviewMessage.ChangedFailedSetups({ failed }))),
		),
		Subscription.make(
			'user',
			userIdStream().pipe(Stream.map((userId) => TaskOverviewMessage.ChangedUserId({ userId }))),
		),
		Subscription.make(
			'route',
			openTaskRouteStream().pipe(Stream.map((route) => TaskOverviewMessage.ChangedRoute({ route }))),
		),
		Subscription.make(
			'open-session',
			[model.route.taskId ? null : (model.route.sessionId ?? null)],
			([sessionId]) =>
				sessionStream(sessionId).pipe(Stream.map((read) => TaskOverviewMessage.ChangedOpenSession({ read }))),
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
		const taskId = openTaskIdFromRoute(model.route, sessionOf(model.openSession)?.task_id)
		const { running, today } = attentionSections(tree.groups.flatMap((group) => group.tasks))
		const taskLink = (entry: TaskRow) => ({
			taskId: entry.task.id,
			selected: entry.task.id === taskId,
			pathname: model.route.pathname,
			onClick: (click: LinkClick) =>
				isPlainLeftClick(click) ? TaskOverviewMessage.ClickedTaskLink({ taskId: entry.task.id }) : undefined,
		})
		return h.div.style({ display: 'contents' }).children(
			h.div.key('running-label').class('section').children('Running'),
			tree.isReady ? null : h.div.key('skeleton').class('skeleton'),
			tree.isReady && running.length === 0
				? h.div.key('none-running').class('empty').children('Nothing running')
				: null,
			...running.map((entry) =>
				AttentionRow(h, {
					...taskLink(entry),
					children: [h.span.class('spin'), h.span.class('ell').children(entry.task.name)],
				}),
			),
			today.length > 0 ? h.div.key('today-label').class('section').children('Today') : null,
			...today.map((entry) =>
				AttentionRow(h, {
					...taskLink(entry),
					className: 'done',
					children: [
						Icon(h, 'Check', Check, { class: 'i sm', strokeWidth: 1.6 }),
						h.span.class('ell').children(entry.task.name),
					],
				}),
			),
		)
	},
})

// -- Needs you ---------------------------------------------------------------------------------------------------------

export const AttentionListProps = Schema.Struct({
	rows: opaque<ReadonlyArray<NotificationRow>>(),
	synced: Schema.Boolean,
})
export type AttentionListProps = typeof AttentionListProps.Type

export const AttentionListEvents = UiSchema.TaggedEnum({
	RequestedOpenNotification: { row: opaque<NotificationRow>() },
	RequestedCloseSidebarOnNarrow: {},
})

export const AttentionListMessage = UiSchema.TaggedEnum({
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ClickedNotification: { row: opaque<NotificationRow>() },
	ClickedDismiss: { row: opaque<NotificationRow>(), index: Schema.Number },
	PressedNextRowKey: { index: Schema.Number },
	PressedPreviousRowKey: { index: Schema.Number },
	PressedDismissKey: { row: opaque<NotificationRow>(), index: Schema.Number },
	CompletedDismissNotification: { dismissed: Schema.Boolean, focusKey: Schema.NullOr(Schema.String) },
	RequestedCloseSidebarTaskOverview: {},
})

// Writes the shared seen state, as the inbox's `dismissNotification` does; the answer says whether the row could go.
export const DismissNotification = Command.make(
	'app/minimalist/DismissNotification',
	{ args: { row: opaque<NotificationRow>(), focusKey: Schema.NullOr(Schema.String) } },
	({ row, focusKey }) =>
		Effect.sync(() =>
			AttentionListMessage.CompletedDismissNotification({ dismissed: dismissNotification(row), focusKey }),
		),
)

// `focusRow`'s target: the index clamped into the list.
const rowKeyAt = (rows: ReadonlyArray<NotificationRow>, index: number) =>
	rows[Math.min(rows.length - 1, Math.max(0, index))]?.key

// Where focus goes when a row is dismissed: the next row, else the previous one, else the list itself (null).
const focusKeyAfterDismiss = (rows: ReadonlyArray<NotificationRow>, index: number): string | null =>
	rows.length === 1 ? null : (rows[index + 1 < rows.length ? index + 1 : index - 1]?.key ?? null)

// `focusRow`: the row's button takes focus and scrolls into view.
const focusRowCommands = (key: string) => [
	HtmlCommand.focus(RowButton.at(key), silent),
	HtmlCommand.scrollIntoView(RowButton.at(key), silent, { block: 'nearest' }),
]

/** Shared notifications first; Running and Today remain a separate task overview. */
export const AttentionList = Html.component({
	name: 'MinimalistAttentionList',
	props: AttentionListProps,
	model: Schema.Struct({ members: opaque<OrgMembersState>() }),
	message: AttentionListMessage,
	events: AttentionListEvents,
}).make({
	init: () => ({ members: { membersMap: new Map(), isLoading: true } }),
	update: {
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ClickedNotification: ($, { row }) => $.emit(AttentionListEvents.RequestedOpenNotification({ row })),
		ClickedDismiss: ($, { row, index }) =>
			$.run(DismissNotification.make({ row, focusKey: focusKeyAfterDismiss($.props.rows, index) })),
		PressedNextRowKey: ($, { index }) => {
			const key = rowKeyAt($.props.rows, index + 1)
			return key === undefined ? $.model : $.run(...focusRowCommands(key))
		},
		PressedPreviousRowKey: ($, { index }) => {
			const key = rowKeyAt($.props.rows, index - 1)
			return key === undefined ? $.model : $.run(...focusRowCommands(key))
		},
		PressedDismissKey: ($, { row, index }) =>
			$.run(DismissNotification.make({ row, focusKey: focusKeyAfterDismiss($.props.rows, index) })),
		CompletedDismissNotification: ($, { dismissed: done, focusKey }) => {
			if (!done) {
				return $.model
			}
			return focusKey === null ? $.run(HtmlCommand.focus(ListRef, silent)) : $.run(...focusRowCommands(focusKey))
		},
		RequestedCloseSidebarTaskOverview: ($) => $.emit(AttentionListEvents.RequestedCloseSidebarOnNarrow()),
	},
	subscriptions: () => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => AttentionListMessage.ChangedMembers({ members }))),
		),
	],
	view: (h, model) => {
		const { rows, synced } = h.props
		const keyMessage =
			(row: NotificationRow, index: number) =>
			(key: {
				readonly key: string
				readonly alt: boolean
				readonly ctrl: boolean
				readonly meta: boolean
				readonly shift: boolean
			}) => {
				if (key.alt || key.ctrl || key.meta || key.shift) {
					return undefined
				}
				if (key.key === 'ArrowDown' || key.key === 'j') {
					return AttentionListMessage.PressedNextRowKey({ index })
				}
				if (key.key === 'ArrowUp' || key.key === 'k') {
					return AttentionListMessage.PressedPreviousRowKey({ index })
				}
				return key.key === 'e' ? AttentionListMessage.PressedDismissKey({ row, index }) : undefined
			}
		// The wrapper is `display: contents`: React drew the list and the overview as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.div
				.key('needs-you')
				.attrs({ role: 'group', 'aria-label': 'Needs you', tabindex: '-1' })
				.ref(ListRef)
				.children(
					h.div
						.key('section')
						.class('section')
						.children(
							`Needs you${rows.length > 0 ? ` · ${rows.length}` : ''}`,
							h.span.class('sp'),
							h.span.class('kbd').children(shortcutHint('next-attention')),
						),
					synced ? null : h.div.key('skeleton').class('skeleton'),
					synced && rows.length === 0
						? h.div.key('empty').class('empty').children('Nothing needs you')
						: null,
					...rows.map((row, index) => {
						const view = notificationRowView(row, model.members.membersMap)
						return h.div
							.key(row.key)
							.class(row.dismissible ? 'task-row' : undefined)
							.attrs({ 'data-notification-kind': row.kind, 'data-notification-key': row.key })
							.children(
								h.button
									.attrs({ type: 'button' })
									.class('row urgent notification-row')
									.ref(RowButton.at(row.key))
									.on('click', AttentionListMessage.ClickedNotification({ row }))
									.on('keydown', keyMessage(row, index), { preventDefault: true })
									.children(
										NotificationMark(h, { kind: row.kind }),
										h.span
											.class('lines')
											.children(
												h.span
													.class('ell')
													.children(
														view.actorName
															? `${view.actorName} ${view.action}`
															: view.action,
													),
												h.span
													.class('ell')
													.children(
														view.subject,
														view.taskName ? ` · ${view.taskName}` : null,
													),
												view.detail ? h.span.class('why ell').children(view.detail) : null,
											),
										h.span.class('rowmeta why').children(view.age),
									),
								row.dismissible
									? h.span.class('row-acts').children(
											h.button
												.attrs({
													type: 'button',
													title: 'Dismiss notification',
													'aria-label': `Dismiss notification for ${view.subject}`,
												})
												.on('click', AttentionListMessage.ClickedDismiss({ row, index }))
												.on('keydown', keyMessage(row, index), { preventDefault: true })
												.children(Icon(h, 'X', X, { class: 'i sm', strokeWidth: 1.6 })),
										)
									: null,
							)
					}),
				),
			TaskOverview(h, {
				props: {},
				onEmit: {
					RequestedCloseSidebarOnNarrow: () => AttentionListMessage.RequestedCloseSidebarTaskOverview(),
				},
			}),
		)
	},
})
