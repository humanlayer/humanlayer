import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from '@humanlayer/ui/components/tabs.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Plus } from 'lucide'

import { LeftSidebarToggleButton } from '@/components/app/LeftSidebarToggleButton.ui'
import { ContextShardsPanel } from '@/components/context-shards/ContextShardsPanel.ui'
import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import { NewHorizontalTabButton } from '@/components/horizontal-tabs/NewHorizontalTabButton.ui'
import { WiredNotificationBell } from '@/components/notifications/WiredNotificationBell.ui'
import { ActiveSessionsTab, type ActiveSessionsTabPaletteIcons } from '@/components/sessions-page/ActiveSessionsTab.ui'
import { DraftsTab } from '@/components/sessions-page/DraftsTab.ui'
import type { SessionsTab } from '@/components/sessions-page/SessionsPage'
import type { SessionsRouteTab, SessionsRouteTo } from '@/components/sessions-page/sessionsRoute'
import { TasksTab, type TasksTabPaletteIcons } from '@/components/sessions-page/TasksTab.ui'
import type { TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { activeSessionsCountStream } from '@/hooks/live-queries/useActiveSessionsCount.ui'
import { draftSessionsCountStream } from '@/hooks/live-queries/useDraftSessionsCount.ui'
import { draftTasksCountStream } from '@/hooks/live-queries/useDraftTasksCount.ui'
import {
	filteredTaskRowsStream,
	filteredTaskSessionRowsStream,
	filteredTasksCountOf,
} from '@/hooks/live-queries/useFilteredTasksCount.ui'
import { useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'
import {
	SessionsPageHotkeyAction,
	sessionsPageHotkeysEnabled,
	sessionsPageHotkeyStream,
} from '@/hooks/useSessionsPageHotkeys.ui'
import type { TaskScope } from '@/lib/tasks/taskScope'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { cn } from '@/lib/utils'

type TaskRows = NonNullable<Stream.Success<ReturnType<typeof filteredTaskRowsStream>>['data']>
type TaskSessionRows = NonNullable<Stream.Success<ReturnType<typeof filteredTaskSessionRowsStream>>['data']>

// The palette's `icon` is a React component until the palette is ported: the React adapter passes them in.
export interface SessionsPagePaletteIcons {
	readonly tasks?: TasksTabPaletteIcons | undefined
	readonly sessions?: ActiveSessionsTabPaletteIcons | undefined
	readonly drafts?: TaskTablePaletteIcons | undefined
}

export const SessionsPageProps = Schema.Struct({
	tab: opaque<SessionsRouteTab>(),
	routeTo: opaque<SessionsRouteTo>(),
	paletteIcons: Schema.optional(opaque<SessionsPagePaletteIcons>()),
})

const SessionsTabSchema = Schema.Literals(['tasks', 'sessions', 'drafts', 'context-shards'])

const SessionsPageMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedOrganizationId: { organizationId: Schema.NullOr(Schema.String) },
	ChangedContextShardCount: { count: Schema.Number },
	ChangedActiveSessionCount: { count: Schema.Number },
	ChangedDraftSessionCount: { count: Schema.Number },
	ChangedDraftTasksCount: { count: Schema.Number },
	ChangedTaskViewMode: { mode: Schema.Literals(['everything', 'mine']) },
	ChangedSelectedUserIds: { selectedUserIds: Schema.Array(Schema.String) },
	ChangedTaskRows: { rows: opaque<TaskRows | undefined>() },
	ChangedTaskSessionRows: { rows: opaque<TaskSessionRows | undefined>() },
	ChangedIsEditing: { isEditing: Schema.Boolean },
	ChangedIsCommandPaletteOpen: { isOpen: Schema.Boolean },
	ChangedSidebarCollapsed: { collapsed: Schema.Boolean },
	RequestedChangeTab: { tab: SessionsTabSchema },
	RequestedCreateSession: {},
	RequestedCreateTask: {},
	RequestedToggleSidebar: {},
	PressedEscape: {},
})

// The tab the page shows: Context Shards only while there is at least one shard.
const activeTabOf = (tab: SessionsRouteTab, contextShardCount: number): SessionsTab =>
	tab === 'sessions' || tab === 'drafts' || (tab === 'context-shards' && contextShardCount > 0) ? tab : 'tasks'

const sessionsTabOf = (value: string): SessionsTab | undefined => {
	switch (value) {
		case 'tasks':
		case 'sessions':
		case 'drafts':
		case 'context-shards':
			return value
		default:
			return undefined
	}
}

const FOCUS_SOURCE = 'keyboard'

// Reset focus and editing when the tab changes.
const ChangeTab = Command.make(
	'app/sessions-page/ChangeTab',
	{ args: { tab: SessionsTabSchema, routeTo: opaque<SessionsRouteTo>() } },
	({ tab, routeTo }) =>
		Effect.suspend(() => {
			const focusStore = useFocusStore.getState()
			focusStore.setFocusedSessionId(null, FOCUS_SOURCE)
			focusStore.setFocusedTaskId(null, FOCUS_SOURCE)
			focusStore.setFocusedTaskDraftId(null, FOCUS_SOURCE)
			focusStore.setEditingSessionId(null)
			return navigate({ to: routeTo, search: { tab } })
		}).pipe(Effect.as(Component.noop)),
)

const CreateSession = Command.make('app/sessions-page/CreateSession', { args: {} }, () =>
	navigate({ to: '/sessions/draft' }).pipe(Effect.as(Component.noop)),
)

const CreateTask = Command.make('app/sessions-page/CreateTask', { args: {} }, () =>
	navigate({ to: '/tasks/new' }).pipe(Effect.as(Component.noop)),
)

const SetSidebarCollapsed = Command.make(
	'app/sessions-page/SetSidebarCollapsed',
	{ args: { collapsed: Schema.Boolean } },
	({ collapsed }) =>
		Effect.sync(() => {
			useSidebarStore.getState().setSidebarCollapsed(collapsed)
		}).pipe(Effect.as(Component.noop)),
)

// Escape - Blur focused element or clear focus (don't navigate back from root).
const ClearFocusOrLeaveTab = Command.make(
	'app/sessions-page/ClearFocusOrLeaveTab',
	{ args: { activeTab: SessionsTabSchema, routeTo: opaque<SessionsRouteTo>() } },
	({ activeTab, routeTo }) =>
		Effect.suspend(() => {
			const { focusedTaskId, focusedTaskDraftId, focusedSessionId } = useFocusStore.getState()
			if (focusedTaskId) {
				useFocusStore.getState().setFocusedTaskId(null, FOCUS_SOURCE)
				return Effect.void
			}
			if (focusedTaskDraftId) {
				useFocusStore.getState().setFocusedTaskDraftId(null, FOCUS_SOURCE)
				return Effect.void
			}
			if (focusedSessionId) {
				useFocusStore.getState().setFocusedSessionId(null, FOCUS_SOURCE)
				return Effect.void
			}

			const activeEl = document.activeElement
			const isBodyOrNull = !activeEl || activeEl === document.body

			if (!isBodyOrNull && activeEl instanceof HTMLElement) {
				// Something is focused - blur it
				return Effect.sync(() => {
					activeEl.blur()
				})
			}
			if (activeTab !== 'tasks') {
				// Navigate back to the logical root task view
				return navigate({ to: routeTo })
			}
			// If already on Tasks, do nothing
			return Effect.void
		}).pipe(Effect.as(Component.noop)),
)

const NAV_ITEMS = [
	{ value: 'tasks', label: 'Tasks' },
	{ value: 'sessions', label: 'Sessions' },
	{ value: 'drafts', label: 'Drafts' },
	{ value: 'context-shards', label: 'Context Shards' },
] as const satisfies ReadonlyArray<{ value: SessionsTab; label: string }>

/**
 * The desktop sessions list page: tabs nav with live count badges, the page-level hotkeys (tab switching, create,
 * Escape), and the three self-contained tab components. Tab selection lives in the URL.
 * Draw it as `SessionsPage(h, { props: { tab, routeTo, paletteIcons? } })`. The `SESSIONS_LIST` hotkey scope is the
 * caller's (`SessionsRoutePage`). The "New workspace tab" button and the traffic-light inset read the shared
 * `HorizontalTabChrome` / `HorizontalTabsProvider` owners above it, and are absent while those are React.
 */
export const SessionsPage = Html.component({
	name: 'SessionsPage',
	props: SessionsPageProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		organizationId: Schema.NullOr(Schema.String),
		contextShardCount: Schema.Number,
		activeSessionCount: Schema.Number,
		draftSessionCount: Schema.Number,
		draftTasksCount: Schema.Number,
		taskViewMode: Schema.Literals(['everything', 'mine']),
		selectedUserIds: Schema.Array(Schema.String),
		taskRows: opaque<TaskRows | undefined>(),
		taskSessionRows: opaque<TaskSessionRows | undefined>(),
		isEditing: Schema.Boolean,
		isCommandPaletteOpen: Schema.Boolean,
		sidebarCollapsed: Schema.Boolean,
	}),
	message: SessionsPageMessage,
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
	restore: false,
}).make({
	init: () => {
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : undefined
		const prefs = useTaskViewPreferencesStore.getState()
		return {
			userId: auth?.user?.id ?? null,
			organizationId: auth?.organizationId ?? null,
			contextShardCount: 0,
			activeSessionCount: 0,
			draftSessionCount: 0,
			draftTasksCount: 0,
			taskViewMode: prefs.mode,
			selectedUserIds: prefs.selectedUserIds,
			taskRows: undefined,
			taskSessionRows: undefined,
			isEditing: useFocusStore.getState().editingSessionId !== null,
			isCommandPaletteOpen: useCommandPaletteStore.getState().isOpen,
			sidebarCollapsed: useSidebarStore.getState().sidebarCollapsed,
		}
	},
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedOrganizationId: ($, { organizationId }) => $.evolve({ organizationId }),
		ChangedContextShardCount: ($, { count }) => $.evolve({ contextShardCount: count }),
		ChangedActiveSessionCount: ($, { count }) => $.evolve({ activeSessionCount: count }),
		ChangedDraftSessionCount: ($, { count }) => $.evolve({ draftSessionCount: count }),
		ChangedDraftTasksCount: ($, { count }) => $.evolve({ draftTasksCount: count }),
		ChangedTaskViewMode: ($, { mode }) => $.evolve({ taskViewMode: mode }),
		ChangedSelectedUserIds: ($, { selectedUserIds }) => $.evolve({ selectedUserIds }),
		ChangedTaskRows: ($, { rows }) => $.evolve({ taskRows: rows }),
		ChangedTaskSessionRows: ($, { rows }) => $.evolve({ taskSessionRows: rows }),
		ChangedIsEditing: ($, { isEditing }) => $.evolve({ isEditing }),
		ChangedIsCommandPaletteOpen: ($, { isOpen }) => $.evolve({ isCommandPaletteOpen: isOpen }),
		ChangedSidebarCollapsed: ($, { collapsed }) => $.evolve({ sidebarCollapsed: collapsed }),
		RequestedChangeTab: ($, { tab }) => $.run(ChangeTab.make({ tab, routeTo: $.props.routeTo })),
		RequestedCreateSession: ($) => $.run(CreateSession.make({})),
		RequestedCreateTask: ($) => $.run(CreateTask.make({})),
		RequestedToggleSidebar: ($) => $.run(SetSidebarCollapsed.make({ collapsed: !$.model.sidebarCollapsed })),
		PressedEscape: ($) =>
			$.run(
				ClearFocusOrLeaveTab.make({
					activeTab: activeTabOf($.props.tab, $.model.contextShardCount),
					routeTo: $.props.routeTo,
				}),
			),
	},
	subscriptions: ({ props, model }) => {
		const activeTab = activeTabOf(props.tab, model.contextShardCount)
		const showContextShards = model.contextShardCount > 0
		const hasOrganization = model.organizationId !== null
		const { userId } = model
		return [
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((id) => SessionsPageMessage.ChangedUserId({ userId: id })),
				),
			),
			Subscription.make(
				'organization-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.organizationId ?? null),
					Stream.changes,
					Stream.map((organizationId) => SessionsPageMessage.ChangedOrganizationId({ organizationId })),
				),
			),
			Subscription.make('context-shards', [hasOrganization], ([enabled]) =>
				apiQueryStream((api) =>
					api.queryClient.contextShards.list.queryOptions({
						input: {},
						enabled,
						refetchInterval: 30_000,
					}),
				).pipe(
					Stream.map((result) => result.data?.data.length ?? 0),
					Stream.changes,
					Stream.map((count) => SessionsPageMessage.ChangedContextShardCount({ count })),
				),
			),
			// Counts for tab badges
			Subscription.make('active-sessions-count', [userId], ([id]) =>
				activeSessionsCountStream(id).pipe(
					Stream.map((count) => SessionsPageMessage.ChangedActiveSessionCount({ count })),
				),
			),
			Subscription.make('draft-sessions-count', [userId], ([id]) =>
				draftSessionsCountStream(id).pipe(
					Stream.map((count) => SessionsPageMessage.ChangedDraftSessionCount({ count })),
				),
			),
			Subscription.make('draft-tasks-count', [userId], ([id]) =>
				draftTasksCountStream(id).pipe(
					Stream.map((count) => SessionsPageMessage.ChangedDraftTasksCount({ count })),
				),
			),
			// The Tasks badge repeats the scope predicate the mounted layout applies, so it stays correct while the Tasks body is unmounted.
			Subscription.make(
				'task-view-mode',
				zustandStream(useTaskViewPreferencesStore, (state) => state.mode).pipe(
					Stream.map((mode) => SessionsPageMessage.ChangedTaskViewMode({ mode })),
				),
			),
			Subscription.make(
				'task-selected-user-ids',
				zustandStream(useTaskViewPreferencesStore, (state) => state.selectedUserIds).pipe(
					Stream.map((selectedUserIds) => SessionsPageMessage.ChangedSelectedUserIds({ selectedUserIds })),
				),
			),
			Subscription.make(
				'filtered-task-rows',
				filteredTaskRowsStream().pipe(
					Stream.map((read) => SessionsPageMessage.ChangedTaskRows({ rows: read.data })),
				),
			),
			Subscription.make('filtered-task-session-rows', [model.taskViewMode === 'mine'], ([needsSessions]) =>
				filteredTaskSessionRowsStream(needsSessions).pipe(
					Stream.map((read) => SessionsPageMessage.ChangedTaskSessionRows({ rows: read.data })),
				),
			),
			Subscription.make(
				'editing-session',
				zustandStream(useFocusStore, (state) => state.editingSessionId !== null).pipe(
					Stream.map((isEditing) => SessionsPageMessage.ChangedIsEditing({ isEditing })),
				),
			),
			Subscription.make(
				'command-palette-open',
				zustandStream(useCommandPaletteStore, (state) => state.isOpen).pipe(
					Stream.map((isOpen) => SessionsPageMessage.ChangedIsCommandPaletteOpen({ isOpen })),
				),
			),
			Subscription.make(
				'sidebar-collapsed',
				zustandStream(useSidebarStore, (state) => state.sidebarCollapsed).pipe(
					Stream.map((collapsed) => SessionsPageMessage.ChangedSidebarCollapsed({ collapsed })),
				),
			),
			sessionsPageHotkeysEnabled({
				enabled: true,
				isEditing: model.isEditing,
				isCommandPaletteOpen: model.isCommandPaletteOpen,
			}) &&
				Subscription.make(
					'sessions-page-hotkeys',
					[HOTKEY_SCOPES.SESSIONS_LIST, activeTab, showContextShards],
					() =>
						sessionsPageHotkeyStream({
							scope: HOTKEY_SCOPES.SESSIONS_LIST,
							activeTab,
							showContextShards,
						}).pipe(
							Stream.map(
								SessionsPageHotkeyAction.$match({
									SelectTab: ({ tab }) => SessionsPageMessage.RequestedChangeTab({ tab }),
									CreateSession: () => SessionsPageMessage.RequestedCreateSession(),
									CreateTask: () => SessionsPageMessage.RequestedCreateTask(),
								}),
							),
						),
				),
			// Escape - Blur focused element or clear focus (don't navigate back from root)
			Subscription.make(
				'sessions-page-escape',
				hotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.SESSIONS_LIST] }).pipe(
					Stream.map(() => SessionsPageMessage.PressedEscape()),
				),
			),
		]
	},
	view: (h, model) => {
		const { tab, paletteIcons } = h.props
		const contextShardCount = model.contextShardCount
		const activeTab = activeTabOf(tab, contextShardCount)
		const { sidebarCollapsed } = model
		const ownsHorizontalChrome = h.reads.chrome?.ownsHorizontalChrome === true
		const taskScope: TaskScope = {
			mode: model.taskViewMode,
			selectedUserIds: [...model.selectedUserIds],
			currentUserId: model.userId,
		}
		const counts = {
			tasks: filteredTasksCountOf(model.taskRows, model.taskSessionRows, taskScope),
			sessions: model.activeSessionCount,
			// Combined count for drafts tab badge (task drafts + session drafts)
			drafts: model.draftTasksCount + model.draftSessionCount,
			'context-shards': contextShardCount,
		}
		const items = NAV_ITEMS.filter((item) => !(item.value === 'context-shards' && counts[item.value] === 0))

		// While the sidebar is collapsed, its toggle and Create Task controls move into the sessions header. While open,
		// both controls stay in the sidebar header.
		const sidebarHeaderActions = sidebarCollapsed
			? h.div.class('flex items-center gap-2').children(
					LeftSidebarToggleButton(h, {
						props: { sidebarCollapsed },
						onEmit: { RequestedToggleSidebar: () => SessionsPageMessage.RequestedToggleSidebar() },
					}),
					Button(h, { type: 'button', size: 'sm', variant: 'default' })
						.attrs({ title: 'Create Task', 'aria-label': 'Create Task' })
						.on('click', SessionsPageMessage.RequestedCreateTask())
						.children(
							Icon(h, 'Plus', Plus, { class: 'size-4' }),
							h.span.children('Create Task'),
							KeyboardShortcut(h, { size: 'xs' }).children('T'),
						),
				)
			: null

		// No border-l: the expanded sidebar draws its own border-r, and with the sidebar collapsed a page-edge border would
		// cut through the macOS traffic lights in the desktop app.
		return h.div.class('flex flex-col h-full').children(
			Tabs(h, {
				props: { value: activeTab, variant: 'underline', tabs: items.map(({ value }) => ({ value })) },
				onEmit: {
					Selected: ({ value }) => {
						const next = sessionsTabOf(value)
						return next === undefined ? undefined : SessionsPageMessage.RequestedChangeTab({ tab: next })
					},
				},
				view: (tabs) =>
					TabsRoot(h, tabs, { class: 'flex flex-col h-full gap-0!' }).children(
						// Header with the sidebar toggle, tabs, and create button. On the sessions root there is no breadcrumb row
						// above, so in the desktop app this is the top of the window and acts as the titlebar drag region. The
						// traffic lights only float over this row once the sidebar is collapsed, so the inset applies to the
						// collapsed state alone.
						h.div
							.attrs({ 'data-tauri-drag-region': '' })
							.class('border-b h-12')
							.children(
								h.div
									.attrs({ 'data-tauri-drag-region': '' })
									.class(
										cn(
											'flex h-full items-center gap-4',
											hasMacWindowControls() &&
												sidebarCollapsed &&
												!ownsHorizontalChrome &&
												'ml-16',
										),
									)
									.children(
										sidebarHeaderActions,
										TabsList(h, tabs, { class: 'h-full' }).children(
											items.map((item) => {
												const count = counts[item.value]
												return TabsTrigger(h, tabs, { value: item.value })
													.key(item.value)
													.children(
														item.label,
														count > 0 ? h.span.children(`(${count})`) : null,
													)
											}),
										),
										NewHorizontalTabButton(h, { props: { class: 'ml-auto mr-2' } }),
										WiredNotificationBell(h, { props: { placement: 'page', class: 'mr-2' } }),
									),
							),
						// Tab content - each tab owns its data, actions, and hotkeys
						TabsContent(h, tabs, {
							value: 'tasks',
							class: 'flex-1 mt-0 min-h-0 overflow-hidden',
						})?.children(TasksTab(h, { props: { paletteIcons: paletteIcons?.tasks } })),
						TabsContent(h, tabs, {
							value: 'sessions',
							class: 'flex-1 mt-0 overflow-y-auto min-h-0',
						})?.children(ActiveSessionsTab(h, { props: { paletteIcons: paletteIcons?.sessions } })),
						TabsContent(h, tabs, {
							value: 'drafts',
							class: 'flex-1 mt-0 overflow-y-auto min-h-0',
						})?.children(DraftsTab(h, { props: { paletteIcons: paletteIcons?.drafts } })),
						// The tab has no entry (so no panel) while there are no shards.
						contextShardCount > 0
							? TabsContent(h, tabs, {
									value: 'context-shards',
									class: 'flex-1 mt-0 min-h-0 overflow-hidden',
								})?.children(ContextShardsPanel(h, { props: {} }))
							: null,
					),
			}),
		)
	},
})
