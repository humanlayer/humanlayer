import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { PanelLeft } from 'lucide'

import {
	HorizontalTabsProvider,
	HorizontalTabsProviderMessage,
} from '@/components/horizontal-tabs/HorizontalTabsProvider.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { navigate, pathnameStream } from '@/effect-ui/router.ui'
import { useNotificationInboxStore } from '@/hooks/stores/notificationInboxStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { horizontalTabDestinationOf } from '@/hooks/useOpenNotification.ui'
import { nextJumpRow } from '@/lib/notifications/next-jump-row'
import type { NotificationRow } from '@/lib/notifications/notification-row'
import { FileDropOverlay } from '@/minimalist/components/FileDropOverlay.ui'
import { Notifier } from '@/minimalist/components/Notifier.ui'
import { SearchPalette } from '@/minimalist/components/SearchPalette.ui'
import { Sidebar } from '@/minimalist/components/Sidebar.ui'
import { Toast } from '@/minimalist/components/Toast.ui'
import { buildTaskTree, settingUpTaskIds } from '@/minimalist/lib/data'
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
import { type MinimalistInbox, minimalistInboxStream, openMinimalistNotification } from '@/minimalist/lib/inbox.ui'
import { matchShortcut, type ShortcutId } from '@/minimalist/lib/shortcuts'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import type { ArchiveTarget } from '@/minimalist/lib/use-archive'
import { archiveTarget } from '@/minimalist/lib/use-archive.ui'
import { markTaskUnreadEffect } from '@/minimalist/lib/use-unread.ui'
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

// The shortcuts the shell runs; the rest (tabs, fork, terminal) belong to their own owners.
const HANDLED = [
	'new-task',
	'search',
	'settings',
	'sidebar',
	'panel',
	'back',
	'forward',
	'next-task',
	'previous-task',
	'recent',
	'archive',
	'mark-unread',
	'attention',
	'next-attention',
] as const satisfies ReadonlyArray<ShortcutId>

const HandledShortcut = Schema.Literals(HANDLED)

const AppShellMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { projects: opaque<ProjectRows>(), pending: Schema.Boolean },
	ChangedArchivedProjects: { projects: opaque<ArchivedProjectRows | undefined>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedRoute: { route: opaque<OpenTaskRoute>() },
	ChangedOpenSession: { read: opaque<OpenSessionRead>() },
	ChangedInbox: { inbox: opaque<MinimalistInbox>() },
	ChangedOpened: { opened: opaque<Readonly<Record<string, number>>>() },
	ChangedPathname: { pathname: Schema.String },
	PressedShortcut: { id: HandledShortcut, digit: Schema.Number },
	ClickedCloseSidebar: {},
	ClickedOpenSidebar: {},
	RequestedDismissToast: { id: Schema.Number },
})

const OpenTask = Command.make('app/minimalist/AppShell/OpenTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/tasks/$taskId', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

const GoHome = Command.make('app/minimalist/AppShell/GoHome', {}, () =>
	navigate({ to: '/', search: {} }).pipe(Effect.as(Component.noop)),
)

const GoSettings = Command.make('app/minimalist/AppShell/GoSettings', {}, () =>
	navigate({ to: '/settings/general' }).pipe(Effect.as(Component.noop)),
)

const StepHistory = Command.make(
	'app/minimalist/AppShell/StepHistory',
	{ args: { by: Schema.Literals([-1, 1]) } },
	({ by }) =>
		Effect.sync(() => {
			if (by === -1) {
				window.history.back()
			} else {
				window.history.forward()
			}
			return Component.noop
		}),
)

// The toast with Undo goes through Sonner, which `SonnerToastBridge` forwards to the minimalist toast.
const ArchiveOpenTask = Command.make(
	'app/minimalist/AppShell/ArchiveOpenTask',
	{ args: { target: opaque<ArchiveTarget>() } },
	({ target }) =>
		Effect.sync(() => {
			void archiveTarget(target, true)
			return Component.noop
		}),
)

const MarkOpenTaskUnread = Command.make(
	'app/minimalist/AppShell/MarkOpenTaskUnread',
	{ args: { taskId: Schema.String, latestSessionId: Schema.String } },
	({ taskId, latestSessionId }) =>
		markTaskUnreadEffect(taskId, latestSessionId, taskId).pipe(Effect.as(Component.noop)),
)

// `openNotification(row)` of `useMinimalistInbox()`; the hook ended with `closeSidebarOnNarrow()`, which the update sends.
// `openedInTab`: the horizontal tabs took the destination, so only the bookkeeping is left.
const OpenNotification = Command.make(
	'app/minimalist/AppShell/OpenNotification',
	{ args: { row: opaque<NotificationRow>(), openedInTab: Schema.Boolean } },
	({ row, openedInTab }) =>
		(openedInTab ? openMinimalistNotification(row, () => Effect.void) : openMinimalistNotification(row)).pipe(
			Effect.as(Component.noop),
		),
)

// Tabs and popup menus sit outside this shell; they still need the app's shortcuts.
const shortcutStream = (): Stream.Stream<{ readonly id: (typeof HANDLED)[number]; readonly digit: number }> =>
	Stream.callback((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKey = (event: KeyboardEvent) => {
					if (event.defaultPrevented || event.isComposing) {
						return
					}
					const hit = matchShortcut(event)
					const id = HANDLED.find((candidate) => candidate === hit?.id)
					if (hit === null || id === undefined) {
						return
					}
					event.preventDefault()
					Queue.offerUnsafe(queue, { id, digit: hit.digit })
				}
				window.addEventListener('keydown', onKey)
				return () => window.removeEventListener('keydown', onKey)
			}),
			(stop) => Effect.sync(stop),
		),
	)

/**
 * The minimalist frame: the sidebar, the page (the `children` slot), the search palette, the notifier, the toast and the
 * file-drop overlay, and the app's keyboard shortcuts. Draw it under a `UiProvider` (and an `UpdateProvider` for the
 * sidebar), with the routed page in the slot:
 *   AppShell(h, { props: {}, slots: { children: page } })
 * Where the horizontal tabs are available a notification opens in a tab, as `useOpenNotification` did.
 */
export const AppShell = Html.component({
	name: 'MinimalistAppShell',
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
		inbox: opaque<MinimalistInbox>(),
		opened: opaque<Readonly<Record<string, number>>>(),
		pathname: Schema.String,
	}),
	message: AppShellMessage,
	slots: ['children'],
	restore: false,
	reads: { ui: UiProvider, tabs: { owner: HorizontalTabsProvider, optional: true } },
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
		inbox: { rows: [], synced: false },
		opened: useNotificationInboxStore.getState().opened,
		pathname: '',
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
		ChangedInbox: ($, { inbox }) => $.evolve({ inbox }),
		ChangedOpened: ($, { opened }) => $.evolve({ opened }),
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ClickedCloseSidebar: ($) => $.send(UiProvider, UiStateMessage.ToggledSidebar()),
		ClickedOpenSidebar: ($) => $.send(UiProvider, UiStateMessage.ToggledSidebar()),
		RequestedDismissToast: ($, { id }) => $.send(UiProvider, UiStateMessage.DismissedToast({ id })),
		PressedShortcut: ($, { id, digit }) => {
			const { model } = $
			const { groups, recent } = buildTaskTree({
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
			const ordered = groups.flatMap((group) => group.tasks)
			const currentTaskId = openTaskIdFromRoute(model.route, sessionOf(model.openSession)?.task_id) ?? null
			const openTask = (taskId: string | undefined) => (taskId ? $.run(OpenTask.make({ taskId })) : $.model)
			const step = (by: 1 | -1) => {
				const index = ordered.findIndex((row) => row.task.id === currentTaskId)
				return openTask(ordered[index === -1 ? 0 : (index + by + ordered.length) % ordered.length]?.task.id)
			}
			switch (id) {
				case 'new-task':
					return $.run(GoHome.make({}))
				case 'search':
					return $.send(UiProvider, UiStateMessage.ChangedSearchOpen({ open: true }))
				case 'settings':
					return $.run(GoSettings.make({}))
				case 'sidebar':
					return $.send(UiProvider, UiStateMessage.ToggledSidebar())
				case 'panel':
					return $.send(UiProvider, UiStateMessage.ToggledPanel())
				case 'back':
					return $.run(StepHistory.make({ by: -1 }))
				case 'forward':
					return $.run(StepHistory.make({ by: 1 }))
				case 'next-task':
					return step(1)
				case 'previous-task':
					return step(-1)
				case 'recent':
					return openTask(recent[digit - 1]?.task.id)
				case 'archive':
					return currentTaskId
						? $.run(ArchiveOpenTask.make({ target: { kind: 'task', id: currentTaskId } }))
						: $.model
				case 'mark-unread': {
					const latest = ordered.find((row) => row.task.id === currentTaskId)?.latest
					return currentTaskId && latest
						? $.run(MarkOpenTaskUnread.make({ taskId: currentTaskId, latestSessionId: latest.id }))
						: $.model
				}
				case 'attention':
					return $.send(UiProvider, UiStateMessage.ToggledAttentionView())
				case 'next-attention': {
					const row = nextJumpRow(model.inbox.rows, model.opened)
					if (!row) {
						return $.send(UiProvider, UiStateMessage.ShowedAttentionView())
					}
					const destination = $.reads.tabs?.isAvailable === true ? horizontalTabDestinationOf(row) : undefined
					const opening = $.run(OpenNotification.make({ row, openedInTab: destination !== undefined }))
					const closing = opening.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow())
					return destination === undefined
						? closing
						: closing.send(
								HorizontalTabsProvider,
								HorizontalTabsProviderMessage.RequestedOpenNotificationDestination({ destination }),
							)
				}
			}
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'tasks',
			taskTreeTasksStream(false).pipe(Stream.map((read) => AppShellMessage.ChangedTasks({ read }))),
		),
		Subscription.make(
			'sessions',
			allSessionsStream().pipe(Stream.map((read) => AppShellMessage.ChangedSessions({ read }))),
		),
		Subscription.make(
			'projects',
			projectsStream().pipe(
				Stream.map((query) =>
					AppShellMessage.ChangedProjects({ projects: query.data, pending: query.isPending }),
				),
			),
		),
		Subscription.make(
			'archived-projects',
			archivedProjectsStream().pipe(
				Stream.map((query) => AppShellMessage.ChangedArchivedProjects({ projects: query.data?.projects })),
			),
		),
		Subscription.make('workspace-projects', [workspaceTaskIdsKey(model.tasks.data ?? [])], ([key]) =>
			workspaceProjectsStream(key).pipe(
				Stream.map((projects) => AppShellMessage.ChangedWorkspaceProjects({ projects })),
			),
		),
		Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(model.sessions.data ?? []))], ([key]) =>
			failedSetupsStream(key).pipe(Stream.map((failed) => AppShellMessage.ChangedFailedSetups({ failed }))),
		),
		Subscription.make(
			'user',
			browserAuthStream().pipe(
				Stream.map((auth) => auth.user?.id),
				Stream.changes,
				Stream.map((userId) => AppShellMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'route',
			openTaskRouteStream().pipe(Stream.map((route) => AppShellMessage.ChangedRoute({ route }))),
		),
		Subscription.make(
			'open-session',
			[model.route.taskId ? null : (model.route.sessionId ?? null)],
			([sessionId]) =>
				sessionStream(sessionId).pipe(Stream.map((read) => AppShellMessage.ChangedOpenSession({ read }))),
		),
		Subscription.make(
			'inbox',
			minimalistInboxStream().pipe(Stream.map((inbox) => AppShellMessage.ChangedInbox({ inbox }))),
		),
		Subscription.make(
			'opened',
			zustandStream(useNotificationInboxStore, (state) => state.opened).pipe(
				Stream.map((opened) => AppShellMessage.ChangedOpened({ opened })),
			),
		),
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => AppShellMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'shortcuts',
			shortcutStream().pipe(Stream.map(({ id, digit }) => AppShellMessage.PressedShortcut({ id, digit }))),
		),
	],
	view: (h, model) => {
		const ui = h.reads.ui
		const inSettings = model.pathname.startsWith('/settings')
		const sidebarShown = ui.sidebarOpen && !inSettings
		const sidebarClosed = !ui.sidebarOpen && !inSettings
		return h.div
			.attrs({ role: 'group', 'aria-label': 'HumanLayer', tabindex: '-1' })
			.class(sidebarClosed ? 'app sidebar-closed' : 'app')
			.children(
				sidebarShown ? Sidebar(h, { props: {} }) : null,
				sidebarShown
					? h.button
							.key('sidebar-scrim')
							.attrs({ type: 'button', 'aria-label': 'Close sidebar' })
							.class('sidebar-scrim')
							.on('click', AppShellMessage.ClickedCloseSidebar())
					: null,
				sidebarClosed
					? h.button
							.key('sidebar-reopen')
							.attrs({ type: 'button', title: 'Open sidebar', 'aria-label': 'Open sidebar' })
							.class('iconbtn sidebar-reopen')
							.on('click', AppShellMessage.ClickedOpenSidebar())
							.children(Icon(h, 'PanelLeft', PanelLeft, { class: 'i' }))
					: null,
				h.slots.children,
				SearchPalette(h, { props: {} }),
				Notifier(h, { props: {} }),
				Toast(h, {
					props: { toast: ui.toast },
					onEmit: { RequestedDismissToast: ({ id }) => AppShellMessage.RequestedDismissToast({ id }) },
				}),
				FileDropOverlay(h, { props: {} }),
			)
	},
})
