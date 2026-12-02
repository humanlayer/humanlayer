import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from '@humanlayer/ui/components/breadcrumb.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { eq } from '@tanstack/db'
import type { NavigateOptions, RegisteredRouter } from '@tanstack/react-router'
import { Effect, Schema, Stream } from 'effect'
import { Check, Link as LinkIcon, Pencil, X } from 'lucide'
import { toast } from 'sonner'

import { LeftSidebarToggleButton } from '@/components/app/LeftSidebarToggleButton.ui'
import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import { NewHorizontalTabButton } from '@/components/horizontal-tabs/NewHorizontalTabButton.ui'
import { WiredNotificationBell } from '@/components/notifications/WiredNotificationBell.ui'
import { SettingsBreadcrumb } from '@/components/settings/SettingsBreadcrumb.ui'
import { RightSidebarToggleButton } from '@/components/sidebar-widget/RightSidebarToggleButton.ui'
import { WiredSessionHostControl } from '@/components/WiredSessionHostControl.ui'
import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate, pathnameStream, pathParamStream, readRouter, searchParamStream } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { sessionActions } from '@/hooks/useSessionActions.ui'
import type { SessionLike } from '@/hooks/useSessionPermissions.ui'
import { sessionPermissionsOf } from '@/hooks/useSessionPermissions.ui'
import { taskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { copySessionDeepLink } from '@/utils/sharing-links'

export function parseBreadcrumbRoute(pathname: string, taskId: string | undefined) {
	const segments = pathname.split('/').filter(Boolean)
	const isSessionsRoute = segments[0] === 'sessions'
	const isTasksRoute = segments[0] === 'tasks'
	const isDraft = isSessionsRoute && segments[1] === 'draft'
	const isNewTask = isTasksRoute && segments[1] === 'new'
	const isTaskDetail = isTasksRoute && taskId
	const isArchiveRoute = segments[0] === 'archive'
	const isArchiveTasks = isArchiveRoute && segments[1] === 'tasks'
	const isArchiveSessions = isArchiveRoute && segments[1] === 'sessions'
	const isSessionsRoot = segments.length === 0 || (isSessionsRoute && segments.length === 1)
	const isSettingsRoute = segments[0] === 'settings'

	return {
		isSessionsRoute,
		isDraft,
		isNewTask,
		isTaskDetail,
		isArchiveTasks,
		isArchiveSessions,
		isSessionsRoot,
		isSettingsRoute,
	}
}

// The `tab` values of the sessions route's search schema.
const SESSION_TABS = ['tasks', 'kanban', 'sessions', 'drafts', 'context-shards', 'shared-tasks'] as const
const SessionTab = Schema.Literals(SESSION_TABS)
type SessionTab = typeof SessionTab.Type

const isSessionTab = (value: unknown): value is SessionTab => SESSION_TABS.some((tab) => tab === value)

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)

const tabOrNull = (value: unknown): SessionTab | null => (isSessionTab(value) ? value : null)

const TaskPermission = Schema.NullOr(Schema.Literals(['read', 'comment', 'edit']))

// The `<Link>`s of the breadcrumb: where each goes.
const LinkTarget = Schema.Struct({
	kind: Schema.Literals(['sessions', 'archiveTasks', 'archiveSessions', 'task']),
	tab: Schema.NullOr(SessionTab),
	taskId: Schema.NullOr(Schema.String),
})
type LinkTarget = typeof LinkTarget.Type

const sessionsLink = (tab: SessionTab | null): LinkTarget => ({ kind: 'sessions', tab, taskId: null })
const ARCHIVE_TASKS_LINK: LinkTarget = { kind: 'archiveTasks', tab: null, taskId: null }
const ARCHIVE_SESSIONS_LINK: LinkTarget = { kind: 'archiveSessions', tab: null, taskId: null }
const taskLink = (taskId: string): LinkTarget => ({ kind: 'task', tab: null, taskId })

const optionsOf = (link: LinkTarget): NavigateOptions<RegisteredRouter> => {
	switch (link.kind) {
		case 'sessions':
			return { to: '/sessions', search: { tab: link.tab ?? undefined } }
		case 'archiveTasks':
			return { to: '/archive/tasks' }
		case 'archiveSessions':
			return { to: '/archive/sessions' }
		case 'task':
			return { to: '/tasks/$taskId', params: { taskId: link.taskId ?? '' } }
	}
}

const pathOfLink = (link: LinkTarget): string => {
	switch (link.kind) {
		case 'sessions':
			return '/sessions'
		case 'archiveTasks':
			return '/archive/tasks'
		case 'archiveSessions':
			return '/archive/sessions'
		case 'task':
			return `/tasks/${link.taskId ?? ''}`
	}
}

// The router's `<Link>` marks itself active when the location is at or below its target and holds its search.
const isActiveLink = (pathname: string, currentTab: SessionTab | null, link: LinkTarget): boolean => {
	const to = pathOfLink(link)
	const pathMatches = pathname === to || pathname.startsWith(`${to}/`)
	if (link.kind !== 'sessions' || link.tab === null) {
		return pathMatches
	}
	return pathMatches && currentTab === link.tab
}

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// The session columns the breadcrumb reads: the permission check and the title.
interface SessionRow extends SessionLike {
	readonly title?: string | null | undefined
}

const TaskName = Schema.Struct({ name: Schema.String })
const LinkedTask = Schema.Struct({ id: Schema.String, name: Schema.String })

export const AppBreadcrumbProps = Schema.Struct({
	rightSidebarOpen: Schema.optional(Schema.Boolean),
	// React showed the right-sidebar toggle only when given `onToggleRightSidebar`: set this when the parent handles `RequestedToggleRightSidebar`.
	canToggleRightSidebar: Schema.optional(Schema.Boolean),
})

export const AppBreadcrumbEvents = UiSchema.TaggedEnum({ RequestedToggleRightSidebar: {} })

const AppBreadcrumbMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedFrom: { from: Schema.NullOr(Schema.String) },
	ChangedTab: { tab: Schema.NullOr(SessionTab) },
	ChangedSession: { session: Schema.NullOr(opaque<SessionRow>()) },
	ChangedTask: { task: Schema.NullOr(TaskName) },
	ChangedSessionTask: { task: Schema.NullOr(LinkedTask) },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedEffectivePermission: { permission: TaskPermission },
	ChangedPromptingEnabled: { enabled: Schema.Boolean },
	Ticked: { now: Schema.Number },
	ChangedSidebarCollapsed: { collapsed: Schema.Boolean },
	RequestedStartEdit: {},
	UpdatedEditValue: { value: Schema.String },
	RequestedSaveTitle: {},
	RequestedCancelEdit: {},
	ClickedCopyLink: {},
	ClickedLink: { link: LinkTarget },
	PreloadedLink: { link: LinkTarget },
	RequestedToggleLeftSidebar: {},
	RequestedToggleRightSidebarButton: {},
})

const GoToLink = Command.make('app/breadcrumb/GoToLink', { args: { link: LinkTarget } }, ({ link }) =>
	navigate(optionsOf(link)).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadLink = Command.make('app/breadcrumb/PreloadLink', { args: { link: LinkTarget } }, ({ link }) =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute(optionsOf(link))
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

const ToggleLeftSidebar = Command.make('app/breadcrumb/ToggleLeftSidebar', {}, () =>
	Effect.sync(() => {
		useSidebarStore.getState().toggleSidebar()
	}).pipe(Effect.as(Component.noop)),
)

const CopySessionLink = Command.make(
	'app/breadcrumb/CopySessionLink',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise(() => copySessionDeepLink(sessionId)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

// The title is saved optimistically; the toast follows the transaction, and nothing waits for it.
const SaveSessionTitle = Command.make(
	'app/breadcrumb/SaveSessionTitle',
	{ args: { user: opaque<UserInfoState>(), sessionId: Schema.String, title: Schema.String } },
	({ user, sessionId, title }) =>
		Effect.sync(() => {
			const transaction = sessionActions(user).updateSessionTitle({ sessionId, title })
			void transaction.isPersisted.promise
				.then(() => toast.success(`Updated title to: ${title}`))
				.catch(() => toast.error('Failed to update title'))
		}).pipe(Effect.as(Component.noop)),
)

// `setTimeout(() => inputRef.current?.focus(), 0)` of `startEdit`: the input takes focus as it is drawn.
const FocusTitleInput = Mount.make('FocusSessionTitleInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const RENAME_HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
	preventDefault: true,
	enableOnFormTags: false,
} as const

const routeNow = () => {
	if (!hasBridge(RouterBridge)) {
		return { pathname: '', sessionId: null, taskId: null, from: null, tab: null }
	}
	const state = readBridge(RouterBridge).state
	// SAFETY: route params are strings.
	const params = state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined
	// SAFETY: the search is the object the route's schema parsed.
	const search = state.location.search as Readonly<Record<string, unknown>>
	return {
		pathname: state.location.pathname,
		sessionId: params?.sessionId ?? null,
		taskId: params?.taskId ?? null,
		from: stringOrNull(search.from),
		tab: tabOrNull(search.tab),
	}
}

const AppBreadcrumbModel = Schema.Struct({
	pathname: Schema.String,
	sessionId: Schema.NullOr(Schema.String),
	taskId: Schema.NullOr(Schema.String),
	from: Schema.NullOr(Schema.String),
	tab: Schema.NullOr(SessionTab),
	session: Schema.NullOr(opaque<SessionRow>()),
	task: Schema.NullOr(TaskName),
	sessionTask: Schema.NullOr(LinkedTask),
	user: opaque<UserInfoState>(),
	userId: Schema.NullOr(Schema.String),
	effectivePermission: TaskPermission,
	promptingEnabled: Schema.Boolean,
	now: Schema.Number,
	sidebarCollapsed: Schema.Boolean,
	isEditing: Schema.Boolean,
	editValue: Schema.String,
})

const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const canManageSessionOf = (model: typeof AppBreadcrumbModel.Type): boolean =>
	sessionPermissionsOf(
		model.session ?? undefined,
		model.userId ?? undefined,
		model.effectivePermission,
		model.promptingEnabled,
		model.now,
	).canManageSession

/**
 * The breadcrumb row above the page: Tasks / Sessions / Archive trails, the session title with inline rename and copy
 * link, the host control and right-sidebar toggle (while the right sidebar is collapsed), the new-tab button and the
 * notification bell. Settings routes draw `SettingsBreadcrumb` and the sessions list draws nothing. Draw it below a
 * `HorizontalTabsProvider` and `HorizontalTabChrome` as `AppBreadcrumb(h, { props: {}, onEmit })`; a parent with a
 * right sidebar passes `{ rightSidebarOpen, canToggleRightSidebar: true }` and maps `RequestedToggleRightSidebar`.
 */
export const AppBreadcrumb = Html.component({
	name: 'AppBreadcrumb',
	props: AppBreadcrumbProps,
	model: AppBreadcrumbModel,
	message: AppBreadcrumbMessage,
	events: AppBreadcrumbEvents,
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
	restore: false,
}).make({
	init: () => ({
		...routeNow(),
		session: null,
		task: null,
		sessionTask: null,
		user: noUser,
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		effectivePermission: null,
		promptingEnabled: useSettingsStore.getState().orgSettings.multiplayerPromptingEnabled,
		now: Date.now(),
		sidebarCollapsed: useSidebarStore.getState().sidebarCollapsed,
		isEditing: false,
		editValue: '',
	}),
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedSessionId: ($, { sessionId }) => $.evolve({ sessionId }),
		ChangedTaskId: ($, { taskId }) => $.evolve({ taskId }),
		ChangedFrom: ($, { from }) => $.evolve({ from }),
		ChangedTab: ($, { tab }) => $.evolve({ tab }),
		ChangedSession: ($, { session }) => $.evolve({ session }),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedSessionTask: ($, { task }) => $.evolve({ sessionTask: task }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedEffectivePermission: ($, { permission }) => $.evolve({ effectivePermission: permission }),
		ChangedPromptingEnabled: ($, { enabled }) => $.evolve({ promptingEnabled: enabled }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ChangedSidebarCollapsed: ($, { collapsed }) => $.evolve({ sidebarCollapsed: collapsed }),
		RequestedStartEdit: ($) => {
			const { session } = $.model
			if (session === null) {
				return $.model
			}
			return $.evolve({ editValue: session.title || '', isEditing: true })
		},
		UpdatedEditValue: ($, { value }) => $.evolve({ editValue: value }),
		RequestedSaveTitle: ($) => {
			const { sessionId, editValue, user } = $.model
			const title = editValue.trim()
			const closed = $.evolve({ isEditing: false })
			if (sessionId === null || title === '') {
				return closed
			}
			return closed.run(SaveSessionTitle.make({ user, sessionId, title }))
		},
		RequestedCancelEdit: ($) => $.evolve({ isEditing: false, editValue: '' }),
		ClickedCopyLink: ($) => {
			const { sessionId } = $.model
			return sessionId === null ? $.model : $.run(CopySessionLink.make({ sessionId }))
		},
		ClickedLink: ($, { link }) => $.run(GoToLink.make({ link })),
		PreloadedLink: ($, { link }) => $.run(PreloadLink.make({ link })),
		RequestedToggleLeftSidebar: ($) => $.run(ToggleLeftSidebar.make({})),
		RequestedToggleRightSidebarButton: ($) => $.emit(AppBreadcrumbEvents.RequestedToggleRightSidebar()),
	},
	subscriptions: ({ model }) => {
		const Msg = AppBreadcrumbMessage
		const taskId = model.session?.task_id ?? null
		const expiresAt = model.session?.multiplayer_prompting_expires_at ?? null
		return [
			Subscription.make(
				'pathname',
				pathnameStream().pipe(Stream.map((pathname) => Msg.ChangedPathname({ pathname }))),
			),
			Subscription.make(
				'session-id',
				pathParamStream('sessionId').pipe(
					Stream.map((sessionId) => Msg.ChangedSessionId({ sessionId: sessionId ?? null })),
				),
			),
			Subscription.make(
				'task-id',
				pathParamStream('taskId').pipe(Stream.map((taskId) => Msg.ChangedTaskId({ taskId: taskId ?? null }))),
			),
			Subscription.make(
				'from',
				searchParamStream('from').pipe(Stream.map((from) => Msg.ChangedFrom({ from: stringOrNull(from) }))),
			),
			Subscription.make(
				'tab',
				searchParamStream('tab').pipe(Stream.map((tab) => Msg.ChangedTab({ tab: tabOrNull(tab) }))),
			),
			Subscription.make('session', [model.sessionId], ([sessionId]) =>
				syncLiveQueryStream((q, { sessionsCollection }) => {
					if (!sessionId) {
						return undefined
					}
					return q.from({ sessions: sessionsCollection }).where(({ sessions }) => eq(sessions.id, sessionId))
				}).pipe(Stream.map((read) => Msg.ChangedSession({ session: read.data?.[0] ?? null }))),
			),
			Subscription.make('task', [model.taskId], ([taskId]) =>
				syncLiveQueryStream((q, { tasksCollection }) => {
					if (!taskId) {
						return undefined
					}
					return q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId))
				}).pipe(
					Stream.map((read) => {
						const task = read.data?.[0]
						return Msg.ChangedTask({ task: task === undefined ? null : { name: task.name } })
					}),
				),
			),
			// The session's linked task, even when it is archived or shared.
			Subscription.make('session-task', [taskId], ([linkedTaskId]) =>
				syncLiveQueryStream((q, { tasksCollection }) => {
					if (!linkedTaskId) {
						return undefined
					}
					return q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, linkedTaskId))
				}).pipe(
					Stream.map((read) => {
						const task = read.data?.[0]
						return Msg.ChangedSessionTask({
							task: task === undefined ? null : { id: task.id, name: task.name },
						})
					}),
				),
			),
			Subscription.make('user-info', userInfoStream().pipe(Stream.map((user) => Msg.ChangedUserInfo({ user })))),
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Msg.ChangedUserId({ userId })),
				),
			),
			Subscription.make(
				'task-permission',
				[taskId, model.session?.resource_owner_user_id ?? null, model.userId],
				([permissionTaskId, ownerId, userId]) =>
					taskPermissionsStream(
						permissionTaskId === null || ownerId === null
							? undefined
							: { id: permissionTaskId, resource_owner_user_id: ownerId },
						userId ?? undefined,
					).pipe(
						Stream.map(({ effectivePermission }) =>
							Msg.ChangedEffectivePermission({ permission: effectivePermission }),
						),
					),
			),
			Subscription.make(
				'prompting-enabled',
				zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled).pipe(
					Stream.map((enabled) => Msg.ChangedPromptingEnabled({ enabled })),
				),
			),
			Subscription.make('prompting-now', [expiresAt === null ? null : expiresAt.toString()], ([key]) =>
				multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(
					Stream.map((now) => Msg.Ticked({ now })),
				),
			),
			Subscription.make(
				'sidebar-collapsed',
				zustandStream(useSidebarStore, (state) => state.sidebarCollapsed).pipe(
					Stream.map((collapsed) => Msg.ChangedSidebarCollapsed({ collapsed })),
				),
			),
			// Shift+R renames, on the session page and not while editing.
			canManageSessionOf(model) &&
				model.sessionId !== null &&
				!model.isEditing &&
				Subscription.make(
					'rename-hotkey',
					hotkeyStream('shift+r', RENAME_HOTKEY_OPTIONS).pipe(Stream.map(() => Msg.RequestedStartEdit())),
				),
		]
	},
	view: (h, model) => {
		const Msg = AppBreadcrumbMessage
		const { sessionId, taskId, from, session, task, sessionTask, pathname, tab } = model
		const route = parseBreadcrumbRoute(pathname, taskId ?? undefined)
		if (route.isSettingsRoute) {
			return SettingsBreadcrumb(h, { props: { pathname } })
		}
		if (route.isSessionsRoot) {
			return h.text('')
		}
		const { isSessionsRoute, isDraft, isNewTask, isTaskDetail, isArchiveTasks, isArchiveSessions } = route
		const { sidebarCollapsed, isEditing, editValue } = model
		const canManageSession = canManageSessionOf(model)

		const needsWindowControlsInset =
			hasMacWindowControls() && sidebarCollapsed && h.reads.chrome?.ownsHorizontalChrome !== true
		const showSidebarWidgetLegend =
			(isSessionsRoute && sessionId !== null && !isDraft && session !== null) || (!!isTaskDetail && task !== null)
		const rightSidebarOpen = h.props.rightSidebarOpen ?? false

		// A `<Link>` as the child of `BreadcrumbLink asChild`.
		const link = (target: LinkTarget) => {
			const active = isActiveLink(pathname, tab, target)
			return h.a
				.attr('href', hrefOf(optionsOf(target)))
				.class(cn(active && 'active'))
				.attr('aria-current', active ? 'page' : undefined)
				.attr('data-status', active ? 'active' : undefined)
				.on('click', (click) => (isPlainLeftClick(click) ? Msg.ClickedLink({ link: target }) : undefined), {
					preventDefault: true,
				})
				.on('mouseenter', Msg.PreloadedLink({ link: target }))
				.on('focus', Msg.PreloadedLink({ link: target }))
		}

		const truncatedPage = (name: string, key: string) =>
			Tooltip(h, {
				key,
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(
						tooltip,
						BreadcrumbPage(h, { class: 'block min-w-0 max-w-[clamp(10rem,32vw,34rem)] truncate' }),
					).children(name, TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [name] })),
			})

		const archiveItems = [
			BreadcrumbItem(h, { class: 'shrink-0' }).children(BreadcrumbPage(h).children('Archive')),
			BreadcrumbSeparator(h),
			BreadcrumbItem(h).children(BreadcrumbPage(h).children(isArchiveTasks ? 'Tasks' : 'Sessions')),
		]

		const tasksLink = () => BreadcrumbLink(h, { class: 'cursor-pointer', element: link(sessionsLink('tasks')) })

		const taskItems = [
			// TASK DETAIL PAGE: Tasks > TaskName
			isTaskDetail && task !== null && from !== 'archive-tasks'
				? [
						BreadcrumbItem(h).children(tasksLink().children('Tasks')),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'min-w-0 shrink' }).children(truncatedPage(task.name, 'task-name')),
					]
				: null,
			// TASK DETAIL PAGE (from archive): Archive > Tasks > TaskName
			isTaskDetail && task !== null && from === 'archive-tasks'
				? [
						BreadcrumbItem(h, { class: 'shrink-0' }).children(
							BreadcrumbLink(h, { class: 'cursor-pointer', element: link(ARCHIVE_TASKS_LINK) }).children(
								'Archive',
							),
						),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'shrink-0' }).children(
							BreadcrumbLink(h, { class: 'cursor-pointer', element: link(ARCHIVE_TASKS_LINK) }).children(
								'Tasks',
							),
						),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'min-w-0 shrink' }).children(truncatedPage(task.name, 'task-name')),
					]
				: null,
			// NEW TASK PAGE: Tasks > New
			isNewTask
				? [
						BreadcrumbItem(h, { class: 'shrink-0' }).children(tasksLink().children('Tasks')),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'shrink-0' }).children(BreadcrumbPage(h).children('New')),
					]
				: null,
		]

		const titleNode = () => {
			if (sessionId === null) {
				return null
			}
			if (isEditing) {
				return h.div.class('flex items-center gap-1').children(
					h.input
						.attrs({ type: 'text', 'aria-label': 'Session name' })
						.class(
							'px-1 py-0.5 text-sm bg-background border rounded font-mono focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none',
						)
						.style({
							width: `${Math.max(10, editValue.length) * 0.6 + 2}em`,
							minWidth: '8em',
							maxWidth: '30em',
						})
						.value(editValue)
						.on('input', ({ value }) => Msg.UpdatedEditValue({ value }))
						.on(
							'keydown',
							({ key }) => {
								if (key === 'Enter') {
									return Msg.RequestedSaveTitle()
								}
								return key === 'Escape' ? Msg.RequestedCancelEdit() : undefined
							},
							{ preventDefault: true },
						)
						.on('blur', Msg.RequestedCancelEdit())
						.onMount(FocusTitleInput()),
					Button(h, { variant: 'ghost', size: 'icon', class: 'h-5 w-5' })
						.attr('aria-label', 'Save title')
						.on('click', Msg.RequestedSaveTitle())
						.on('mousedown', () => undefined, { preventDefault: 'always' })
						.children(Icon(h, 'Check', Check, { class: 'h-3 w-3' })),
					Button(h, { variant: 'ghost', size: 'icon', class: 'h-5 w-5' })
						.attr('aria-label', 'Cancel edit')
						.on('click', Msg.RequestedCancelEdit())
						.on('mousedown', () => undefined, { preventDefault: 'always' })
						.children(Icon(h, 'X', X, { class: 'h-3 w-3' })),
				)
			}
			const displayTitle = session?.title || `Session ${sessionId.slice(0, 8)}`
			const copyLinkShortcut = formatShortcut(hotkeysCatalog.sessionDetail.shortcuts.copyPrimaryUrl.display)
			return BreadcrumbPage(h, {
				class: 'flex min-w-0 max-w-[clamp(8rem,28vw,30rem)] items-center gap-1',
			}).children(
				Tooltip(h, {
					key: 'title',
					props: {},
					view: (tooltip) =>
						TooltipSpanTrigger(tooltip, h.span.class('min-w-0 truncate')).children(
							displayTitle,
							TooltipContent(h, tooltip, { class: 'max-w-[600px]', children: [displayTitle] }),
						),
				}),
				canManageSession
					? Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'h-5 w-5 shrink-0 opacity-50 hover:opacity-100',
						})
							.attr('aria-label', 'Edit session title')
							.on('click', Msg.RequestedStartEdit())
							.children(Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3' }))
					: null,
				Tooltip(h, {
					key: 'copy-link',
					props: {},
					view: (tooltip) =>
						TooltipTrigger(
							tooltip,
							Button(h, {
								type: 'button',
								variant: 'ghost',
								size: 'icon',
								class: 'h-5 w-5 shrink-0 opacity-50 hover:opacity-100',
							})
								.attr('aria-label', 'Copy session link')
								.on('click', Msg.ClickedCopyLink()),
						).children(
							Icon(h, 'Link', LinkIcon, { class: 'h-3 w-3' }),
							TooltipContent(h, tooltip, {
								children: [
									h.p
										.class('flex items-center gap-1')
										.children(
											'Copy session link ',
											KeyboardShortcut(h, { size: 'xs' }).children(copyLinkShortcut),
										),
								],
							}),
						),
				}),
			)
		}

		const sessionListLabel = (sessionsTab: SessionTab | null) => {
			if (sessionsTab === 'sessions') {
				return 'Sessions'
			}
			return sessionsTab === 'drafts' ? 'Drafts' : 'Tasks'
		}
		const listTab = sessionId !== null || isDraft ? 'sessions' : tab

		const sessionItems = [
			// Sessions root: "Archived Sessions" when from archive
			sessionTask === null && from === 'archive-sessions' && sessionId !== null
				? BreadcrumbItem(h, { class: 'shrink-0' }).children(
						BreadcrumbLink(h, { class: 'cursor-pointer', element: link(ARCHIVE_SESSIONS_LINK) }).children(
							'Archived Sessions',
						),
					)
				: null,
			// Sessions root: only when NOT in a task context and NOT from archive
			sessionTask === null && from !== 'archive-sessions'
				? BreadcrumbItem(h, { class: 'shrink-0' }).children(
						BreadcrumbLink(h, { class: 'cursor-pointer', element: link(sessionsLink(listTab)) }).children(
							sessionListLabel(listTab),
						),
					)
				: null,
			isDraft
				? [
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'shrink-0' }).children(BreadcrumbPage(h).children('Draft')),
					]
				: null,
			// Task context breadcrumb: Tasks > TaskName (when session has task)
			sessionId !== null && !isDraft && sessionTask !== null
				? [
						BreadcrumbItem(h, { class: 'shrink-0' }).children(tasksLink().children('Tasks')),
						BreadcrumbSeparator(h),
						BreadcrumbItem(h, { class: 'min-w-0 shrink' }).children(
							BreadcrumbLink(h, {
								element: link(taskLink(sessionTask.id)).class(
									'block min-w-0 max-w-[clamp(8rem,24vw,24rem)] truncate',
								),
							}).children(sessionTask.name),
						),
					]
				: null,
			// Session detail with inline editing
			sessionId !== null && !isDraft
				? [BreadcrumbSeparator(h), BreadcrumbItem(h, { class: 'min-w-0 shrink' }).children(titleNode())]
				: null,
		]

		const breadcrumbList = BreadcrumbList(h, {
			class: 'min-w-0 flex-1 flex-nowrap overflow-hidden [&_[data-slot=breadcrumb-separator]]:shrink-0',
		}).attr('data-tauri-drag-region', 'true')
		const routeList = () => {
			if (isArchiveTasks || isArchiveSessions) {
				return breadcrumbList.children(archiveItems)
			}
			if (isTaskDetail || isNewTask) {
				return breadcrumbList.children(...taskItems)
			}
			return isSessionsRoute ? breadcrumbList.children(...sessionItems) : breadcrumbList
		}

		return Breadcrumb(h)
			.attr('data-tauri-drag-region', 'true')
			.class(
				cn(
					'flex h-9 items-center py-1 font-mono text-sm shrink-0 pr-4 min-w-0 w-full overflow-hidden',
					// When this row hosts the traffic lights (collapsed sidebar), only
					// inset past them. The fixed height prevents the toggle button from
					// making the row taller than the expanded-sidebar breadcrumb row.
					needsWindowControlsInset && 'ml-16',
				),
			)
			.children(
				h.div
					.attr('data-tauri-drag-region', 'true')
					.class('@container flex min-w-0 w-full items-center justify-between gap-6 overflow-hidden')
					.children(
						sidebarCollapsed
							? LeftSidebarToggleButton(h, {
									props: { sidebarCollapsed },
									onEmit: { RequestedToggleSidebar: () => Msg.RequestedToggleLeftSidebar() },
								})
							: null,
						routeList(),
						// Host + sidebar toggle live here only while the right sidebar is collapsed; when it's open,
						// the full-height sidebar's header strip hosts them instead.
						showSidebarWidgetLegend && !rightSidebarOpen
							? h.div.class('flex min-w-0 shrink-0 items-center gap-2 text-muted-foreground').children(
									sessionId !== null && !isDraft
										? h.div
												.class(
													'flex min-w-0 max-w-[clamp(8rem,22vw,20rem)] justify-end text-sm',
												)
												.children(
													WiredSessionHostControl(h, {
														props: { sessionId, className: 'max-w-full' },
													}),
												)
										: null,
									h.props.canToggleRightSidebar === true
										? RightSidebarToggleButton(h, {
												props: { sidebarCollapsed: true },
												onEmit: {
													RequestedToggleSidebar: () =>
														Msg.RequestedToggleRightSidebarButton(),
												},
											})
										: null,
								)
							: null,
						NewHorizontalTabButton(h, { props: { class: 'ml-2' } }),
						WiredNotificationBell(h, { props: { placement: 'page', class: 'ml-1' } }),
					),
			)
	},
})
