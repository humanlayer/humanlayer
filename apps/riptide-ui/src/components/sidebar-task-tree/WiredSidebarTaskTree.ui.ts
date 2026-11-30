import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { SidebarFooterBar } from '@humanlayer/ui/components/sidebar/SidebarFooterBar.ui'
import { SidebarHeaderBar } from '@humanlayer/ui/components/sidebar/SidebarHeaderBar.ui'
import { SidebarScrollArea } from '@humanlayer/ui/components/sidebar/SidebarScrollArea.ui'
import { SidebarSectionHeader } from '@humanlayer/ui/components/sidebar/SidebarSectionHeader.ui'
import { SidebarShell } from '@humanlayer/ui/components/sidebar/SidebarShell.ui'
import type { SidebarItem, SidebarSession, SidebarTask } from '@humanlayer/ui/components/sidebar/types'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { LeftSidebarToggleButton } from '@/components/app/LeftSidebarToggleButton.ui'
import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import type { ProjectOnboardingState } from '@/components/onboarding/CreateFirstProjectStep'
import { getOnboardingProgress, GitHubProgress } from '@/components/onboarding/onboarding-progress'
import {
	collaborationOf,
	gitHubProgressStream,
	hasReadyAgentNow,
	initialProjectOnboarding,
	OnboardingSettings,
	projectOnboardingStream,
	sameOnboardingSettings,
	selectOnboardingSettings,
} from '@/components/onboarding/OnboardingChecklist.ui'
import { SidebarOnboarding } from '@/components/onboarding/SidebarOnboarding.ui'
import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { archiveBindingStream, readArchiveBinding } from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { draftSessionsCountStream } from '@/hooks/live-queries/useDraftSessionsCount.ui'
import { draftTasksCountStream } from '@/hooks/live-queries/useDraftTasksCount.ui'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { type CommandPaletteAction, useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type ArchiveKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { archiveSessionAction, archiveTaskAction } from '@/hooks/useArchiveActions.ui'
import {
	explainArchiveBinding,
	leaveLeftNavForMain,
	LeftNavHotkeyAction,
	leftNavHotkeyStream,
} from '@/hooks/useLeftNavHotkeys.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { isDesktop } from '@/lib/utils'

import {
	expandedTaskIdsStream,
	focusNext,
	focusPrev,
	jumpFirst,
	jumpLast,
	routeSessionIdStream,
	routeSessionTaskIdStream,
	routeTaskIdStream,
	ScrollToFocusedSidebarItem,
	sidebarNavigationOf,
} from './useSidebarNavigation.ui'
import type { SidebarTaskTreeQueryResult } from './useSidebarTaskTreeQuery'
import { sidebarTaskTreeQueryStream } from './useSidebarTaskTreeQuery.ui'
import { WiredSessionRow } from './WiredSessionRow.ui'
import { WiredTaskRow } from './WiredTaskRow.ui'

type PaletteIcon = NonNullable<CommandPaletteAction['icon']>

const LOADING_ROW_KEYS = ['task-row-1', 'task-row-2', 'task-row-3', 'task-row-4', 'task-row-5']

export const WiredSidebarTaskTreeProps = Schema.Struct({
	// The palette's `icon` is a React component until the palette is ported: the caller passes FolderArchive and Archive in.
	paletteIcon: Schema.optional(opaque<PaletteIcon>()),
	sessionPaletteIcon: Schema.optional(opaque<PaletteIcon>()),
})

const WiredSidebarTaskTreeMessage = UiSchema.TaggedEnum({
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedTaskTree: { result: opaque<SidebarTaskTreeQueryResult>() },
	ChangedDraftTaskCount: { count: Schema.Number },
	ChangedDraftSessionCount: { count: Schema.Number },
	ChangedSidebarFocused: { isFocused: Schema.Boolean },
	ChangedShowTaskPhaseLabels: { show: Schema.Boolean },
	ChangedExpectedScope: { expectedScope: Schema.NullOr(Schema.String) },
	ChangedOnboardingDismissedAt: { dismissedAt: Schema.NullOr(Schema.Number) },
	ChangedHasReadyAgent: { hasReadyAgent: Schema.Boolean },
	ChangedOnboardingSettings: { settings: OnboardingSettings },
	ChangedProjectOnboarding: { state: opaque<ProjectOnboardingState>() },
	ChangedGitHubProgress: { github: GitHubProgress },
	ChangedExpandedTaskIds: { ids: Schema.Array(Schema.String) },
	ChangedRouteTaskId: { taskId: Schema.NullOr(Schema.String) },
	ChangedRouteSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedRouteSessionTaskId: { taskId: opaque<string | null | undefined>() },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	PressedLeftNavHotkey: { action: opaque<LeftNavHotkeyAction>() },
	ClickedOpenCommandPalette: {},
	ClickedCreateTask: {},
	ClickedDraftsHeader: {},
	RequestedToggleSidebar: {},
	ToggledTaskPhaseLabels: { checked: Schema.Boolean },
	RequestedCreateFirstTask: { projectId: Schema.optional(Schema.String) },
	RequestedCreateWorkflowTask: { projectId: Schema.optional(Schema.String) },
})

const WiredSidebarTaskTreeModel = Schema.Struct({
	authUserId: Schema.NullOr(Schema.String),
	user: opaque<UserInfoState>(),
	tree: opaque<SidebarTaskTreeQueryResult>(),
	draftTaskCount: Schema.Number,
	draftSessionCount: Schema.Number,
	isSidebarFocused: Schema.Boolean,
	showTaskPhaseLabels: Schema.Boolean,
	expectedScope: Schema.NullOr(Schema.String),
	onboardingDismissedAt: Schema.NullOr(Schema.Number),
	hasReadyAgent: Schema.Boolean,
	settings: OnboardingSettings,
	projectOnboarding: opaque<ProjectOnboardingState>(),
	github: GitHubProgress,
	expandedTaskIds: Schema.Array(Schema.String),
	routeTaskId: Schema.NullOr(Schema.String),
	routeSessionId: Schema.NullOr(Schema.String),
	routeSessionTaskId: opaque<string | null | undefined>(),
	archiveBinding: opaque<ArchiveKeybinding>(),
})

type WiredSidebarTaskTreeModel = typeof WiredSidebarTaskTreeModel.Type

const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const emptyTree: SidebarTaskTreeQueryResult = {
	tasks: [],
	standaloneSessions: [],
	isReady: false,
	isLoading: true,
	taskCount: 0,
	sessionCount: 0,
}

const authUserIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

type RouteParams = Readonly<Record<string, string | undefined>>

// `useMatch({ from: routeId, shouldThrow: false })?.params[name]`.
const routeParamNow = (routeId: string, name: string): string | null => {
	if (!hasBridge(RouterBridge)) {
		return null
	}
	// SAFETY: the matched route's params carry its path params as strings.
	const params = readRouter().state.matches.find((match) => match.routeId === routeId)?.params as
		| RouteParams
		| undefined
	return params?.[name] ?? null
}

// The task a focused item belongs to: a task is its own, a session names its task, a standalone session has none.
const taskIdOfFocused = (item: SidebarItem): string | null => {
	if (item.type === 'task') {
		return item.id
	}
	if (item.type === 'session') {
		return item.taskId
	}
	return null
}

const navigationOf = (model: WiredSidebarTaskTreeModel) =>
	sidebarNavigationOf({
		tasks: model.tree.tasks,
		standaloneSessions: model.tree.standaloneSessions,
		expandedTaskIds: [...model.expandedTaskIds],
		routeTaskId: model.routeTaskId ?? undefined,
		sessionTaskId: model.routeSessionTaskId,
	})

const OpenCommandPalette = Command.make('app/sidebar-task-tree/OpenCommandPalette', {}, () =>
	Effect.sync(() => {
		useCommandPaletteStore.getState().open()
	}).pipe(Effect.as(Component.noop)),
)

const GoToNewTask = Command.make('app/sidebar-task-tree/GoToNewTask', {}, () =>
	navigate({ to: '/tasks/new' }).pipe(Effect.as(Component.noop)),
)

const GoToDrafts = Command.make('app/sidebar-task-tree/GoToDrafts', {}, () =>
	navigate({ to: '/sessions', search: { tab: 'drafts' } }).pipe(Effect.as(Component.noop)),
)

const ToggleSidebar = Command.make('app/sidebar-task-tree/ToggleSidebar', {}, () =>
	Effect.sync(() => {
		useSidebarStore.getState().toggleSidebar()
	}).pipe(Effect.as(Component.noop)),
)

// Onboarding actions open Launcher V3 with the matching workflow selected.
const CreateFirstTask = Command.make(
	'app/sidebar-task-tree/CreateFirstTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) =>
		navigate({ to: '/tasks/new', search: { workflow: 'freeform', projectId } }).pipe(Effect.as(Component.noop)),
)

const CreateWorkflowTask = Command.make(
	'app/sidebar-task-tree/CreateWorkflowTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) =>
		navigate({ to: '/tasks/new', search: { workflow: 'outline_only', showWorkflow: true, projectId } }).pipe(
			Effect.as(Component.noop),
		),
)

// The switch writes the store first, then the server; the server's answer is applied once it comes back.
const ChangeTaskPhaseLabels = Command.make(
	'app/sidebar-task-tree/ChangeTaskPhaseLabels',
	{ args: { checked: Schema.Boolean } },
	({ checked }) =>
		Effect.sync(() => {
			const settings = useSettingsStore.getState()
			settings.setShowTaskPhaseLabels(checked)
			settings.markMutationInFlight()
		}).pipe(
			Effect.andThen(
				Effect.suspend(() =>
					mutate(
						readApi().queryClient.auth.user.settings.update.mutationOptions({
							onSuccess: (data) => {
								useSettingsStore.setState({ _lastMutationAt: 0 })
								useSettingsStore.getState().applyServerSettings(data)
							},
							onError: () => useSettingsStore.setState({ _lastMutationAt: 0 }),
						}),
						{ showTaskPhaseLabels: checked },
					),
				),
			),
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

const LeaveLeftNav = Command.make('app/sidebar-task-tree/LeaveLeftNav', {}, () =>
	leaveLeftNavForMain.pipe(Effect.as(Component.noop)),
)

const ExplainArchiveBinding = Command.make('app/sidebar-task-tree/ExplainArchiveBinding', {}, () =>
	explainArchiveBinding.pipe(Effect.as(Component.noop)),
)

const FocusNextItem = Command.make(
	'app/sidebar-task-tree/FocusNextItem',
	{ args: { items: opaque<SidebarItem[]>() } },
	({ items }) => focusNext(items).pipe(Effect.as(Component.noop)),
)

const FocusPreviousItem = Command.make(
	'app/sidebar-task-tree/FocusPreviousItem',
	{ args: { items: opaque<SidebarItem[]>() } },
	({ items }) => focusPrev(items).pipe(Effect.as(Component.noop)),
)

const JumpToFirstItem = Command.make(
	'app/sidebar-task-tree/JumpToFirstItem',
	{ args: { items: opaque<SidebarItem[]>() } },
	({ items }) => jumpFirst(items).pipe(Effect.as(Component.noop)),
)

const JumpToLastItem = Command.make(
	'app/sidebar-task-tree/JumpToLastItem',
	{ args: { items: opaque<SidebarItem[]>() } },
	({ items }) => jumpLast(items).pipe(Effect.as(Component.noop)),
)

// `handleSelectFocused`: open the focused item, then hand the keyboard to the main area.
const SelectFocusedItem = Command.make('app/sidebar-task-tree/SelectFocusedItem', {}, () =>
	Effect.suspend(() => {
		const item = useFocusStore.getState().focusedSidebarItem
		if (!item) {
			return Effect.void
		}
		const opened =
			item.type === 'task'
				? navigate({ to: '/tasks/$taskId', params: { taskId: item.id } })
				: navigate({ to: '/sessions/$sessionId', params: { sessionId: item.id } })
		return opened.pipe(Effect.andThen(Effect.sync(() => focusMainAndReleaseSpatialDomFocus())))
	}).pipe(Effect.as(Component.noop)),
)

const ExpandFocusedItem = Command.make('app/sidebar-task-tree/ExpandFocusedItem', {}, () =>
	Effect.sync(() => {
		const item = useFocusStore.getState().focusedSidebarItem
		if (!item) {
			return
		}
		const taskId = taskIdOfFocused(item)
		if (taskId) {
			useSidebarStore.getState().expandTask(taskId)
		}
	}).pipe(Effect.as(Component.noop)),
)

const CollapseFocusedItem = Command.make(
	'app/sidebar-task-tree/CollapseFocusedItem',
	{ args: { effectiveExpandedTaskIds: Schema.Array(Schema.String) } },
	({ effectiveExpandedTaskIds }) =>
		Effect.sync(() => {
			const item = useFocusStore.getState().focusedSidebarItem
			if (!item) {
				return
			}
			const taskId = taskIdOfFocused(item)
			if (!taskId) {
				return
			}
			if (effectiveExpandedTaskIds.includes(taskId)) {
				useSidebarStore.getState().collapseTask(taskId)
				if (item.type === 'session') {
					useFocusStore.getState().setFocusedSidebarItem({ type: 'task', id: taskId })
				}
			} else {
				useSidebarStore.getState().expandTask(taskId)
			}
		}).pipe(Effect.as(Component.noop)),
)

// `handleArchiveFocused`: archive what the owner has focused, leave its page when it was open, and move the focus on.
const ArchiveFocusedItem = Command.make(
	'app/sidebar-task-tree/ArchiveFocusedItem',
	{
		args: {
			user: opaque<UserInfoState>(),
			tasks: opaque<SidebarTask[]>(),
			standaloneSessions: opaque<SidebarSession[]>(),
			routeSessionId: Schema.NullOr(Schema.String),
			navigableItems: opaque<SidebarItem[]>(),
		},
	},
	({ user, tasks, standaloneSessions, routeSessionId, navigableItems }) =>
		Effect.gen(function* () {
			const item = useFocusStore.getState().focusedSidebarItem
			if (!item) {
				return Component.noop
			}

			let archived = false
			if (item.type === 'task') {
				const task = tasks.find((candidate) => candidate.id === item.id)
				if (task) {
					archived = yield* archiveTaskAction({
						id: task.id,
						name: task.name,
						ownerUserId: task.ownerUserId,
						sessionIds: task.sessions.map((session) => session.id),
					})
				}
			} else {
				const parentTask = item.type === 'session' ? tasks.find((task) => task.id === item.taskId) : undefined
				const session =
					parentTask?.sessions.find((candidate) => candidate.id === item.id) ??
					standaloneSessions.find((candidate) => candidate.id === item.id)
				if (session) {
					archived = yield* archiveSessionAction(user, {
						id: session.id,
						name: session.name,
						ownerUserId: session.ownerUserId,
					})
					if (archived && routeSessionId === session.id) {
						yield* parentTask
							? navigate({ to: '/tasks/$taskId', params: { taskId: parentTask.id } })
							: navigate({ to: '/sessions' })
					}
				}
			}

			if (!archived) {
				return Component.noop
			}
			if (item.type === 'task') {
				useFocusStore.getState().focusAfterSidebarTaskRemoved(navigableItems, item.id)
				return Component.noop
			}
			const currentIndex = navigableItems.findIndex(
				(candidate) => candidate.id === item.id && candidate.type === item.type,
			)
			const nextItem = navigableItems[currentIndex + 1] ?? navigableItems[currentIndex - 1]
			useFocusStore.getState().setFocusedSidebarItem(nextItem ?? null)
			return Component.noop
		}),
)

const WiredSidebarTaskTreeDef = Html.component({
	name: 'WiredSidebarTaskTree',
	props: WiredSidebarTaskTreeProps,
	model: WiredSidebarTaskTreeModel,
	message: WiredSidebarTaskTreeMessage,
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
	restore: false,
})

/**
 * The task tree of the app's left sidebar: its header, the onboarding card, the drafts, tasks and standalone sessions,
 * and the footer with the labels switch. It follows the keyboard focus (j/k, g g, enter, h/l and the archive key while
 * the sidebar holds it) and scrolls the focused row into view. Draw it as `WiredSidebarTaskTree(h, { props: {} })` below
 * a `HorizontalTabChrome`, which says whether the strip owns the titlebar. The palette's Archive icons are React
 * components: the caller passes `paletteIcon` (FolderArchive, for tasks) and `sessionPaletteIcon` (Archive).
 */
export const WiredSidebarTaskTree = WiredSidebarTaskTreeDef.make({
	init: () => {
		const settings = useSettingsStore.getState()
		return {
			authUserId: authUserIdNow(),
			user: noUser,
			tree: emptyTree,
			draftTaskCount: 0,
			draftSessionCount: 0,
			isSidebarFocused: useFocusStore.getState().focusedArea === 'LEFT_NAV',
			showTaskPhaseLabels: settings.showTaskPhaseLabels,
			expectedScope: settings._serverSettingsRequestedScope,
			onboardingDismissedAt: settings.onboardingDismissedAt,
			hasReadyAgent: hasReadyAgentNow(),
			settings: selectOnboardingSettings(settings),
			projectOnboarding: initialProjectOnboarding(),
			github: 'hidden' as const,
			expandedTaskIds: useSidebarStore.getState().expandedTaskIds,
			routeTaskId: routeParamNow('/_app/tasks/$taskId', 'taskId'),
			routeSessionId: routeParamNow('/_app/sessions/$sessionId', 'sessionId'),
			routeSessionTaskId: undefined,
			archiveBinding: readArchiveBinding(),
		}
	},
	update: {
		ChangedAuthUserId: ($, { userId }) => $.evolve({ authUserId: userId }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedTaskTree: ($, { result }) => $.evolve({ tree: result }),
		ChangedDraftTaskCount: ($, { count }) => $.evolve({ draftTaskCount: count }),
		ChangedDraftSessionCount: ($, { count }) => $.evolve({ draftSessionCount: count }),
		ChangedSidebarFocused: ($, { isFocused }) => $.evolve({ isSidebarFocused: isFocused }),
		ChangedShowTaskPhaseLabels: ($, { show }) => $.evolve({ showTaskPhaseLabels: show }),
		ChangedExpectedScope: ($, { expectedScope }) => $.evolve({ expectedScope }),
		ChangedOnboardingDismissedAt: ($, { dismissedAt }) => $.evolve({ onboardingDismissedAt: dismissedAt }),
		ChangedHasReadyAgent: ($, { hasReadyAgent }) => $.evolve({ hasReadyAgent }),
		ChangedOnboardingSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedProjectOnboarding: ($, { state }) => $.evolve({ projectOnboarding: state }),
		ChangedGitHubProgress: ($, { github }) => $.evolve({ github }),
		ChangedExpandedTaskIds: ($, { ids }) => $.evolve({ expandedTaskIds: ids }),
		ChangedRouteTaskId: ($, { taskId }) => $.evolve({ routeTaskId: taskId }),
		ChangedRouteSessionId: ($, { sessionId }) => $.evolve({ routeSessionId: sessionId }),
		ChangedRouteSessionTaskId: ($, { taskId }) => $.evolve({ routeSessionTaskId: taskId }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ archiveBinding: binding }),
		PressedLeftNavHotkey: ($, { action }) => {
			const { navigableItems, effectiveExpandedTaskIds } = navigationOf($.model)
			return LeftNavHotkeyAction.$match(action, {
				Escape: () => $.run(LeaveLeftNav.make()),
				FocusNext: () => $.run(FocusNextItem.make({ items: navigableItems })),
				FocusPrev: () => $.run(FocusPreviousItem.make({ items: navigableItems })),
				Select: () => $.run(SelectFocusedItem.make()),
				JumpFirst: () => $.run(JumpToFirstItem.make({ items: navigableItems })),
				JumpLast: () => $.run(JumpToLastItem.make({ items: navigableItems })),
				Expand: () => $.run(ExpandFocusedItem.make()),
				Collapse: () => $.run(CollapseFocusedItem.make({ effectiveExpandedTaskIds })),
				Archive: () =>
					$.run(
						ArchiveFocusedItem.make({
							user: $.model.user,
							tasks: $.model.tree.tasks,
							standaloneSessions: $.model.tree.standaloneSessions,
							routeSessionId: $.model.routeSessionId,
							navigableItems,
						}),
					),
				ExplainArchiveBinding: () => $.run(ExplainArchiveBinding.make()),
			})
		},
		ClickedOpenCommandPalette: ($) => $.run(OpenCommandPalette.make()),
		ClickedCreateTask: ($) => $.run(GoToNewTask.make()),
		ClickedDraftsHeader: ($) => $.run(GoToDrafts.make()),
		RequestedToggleSidebar: ($) => $.run(ToggleSidebar.make()),
		ToggledTaskPhaseLabels: ($, { checked }) =>
			$.evolve({ showTaskPhaseLabels: checked }).run(ChangeTaskPhaseLabels.make({ checked })),
		RequestedCreateFirstTask: ($, { projectId }) => $.run(CreateFirstTask.make({ projectId })),
		RequestedCreateWorkflowTask: ($, { projectId }) => $.run(CreateWorkflowTask.make({ projectId })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth-user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredSidebarTaskTreeMessage.ChangedAuthUserId({ userId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => WiredSidebarTaskTreeMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make('task-tree', [model.authUserId], ([authUserId]) =>
			sidebarTaskTreeQueryStream(authUserId ?? undefined).pipe(
				Stream.map((result) => WiredSidebarTaskTreeMessage.ChangedTaskTree({ result })),
			),
		),
		Subscription.make('draft-task-count', [model.user.userId ?? null], ([userId]) =>
			draftTasksCountStream(userId).pipe(
				Stream.map((count) => WiredSidebarTaskTreeMessage.ChangedDraftTaskCount({ count })),
			),
		),
		Subscription.make('draft-session-count', [model.user.userId ?? null], ([userId]) =>
			draftSessionsCountStream(userId).pipe(
				Stream.map((count) => WiredSidebarTaskTreeMessage.ChangedDraftSessionCount({ count })),
			),
		),
		Subscription.make(
			'sidebar-focused',
			zustandStream(useFocusStore, (state) => state.focusedArea === 'LEFT_NAV').pipe(
				Stream.map((isFocused) => WiredSidebarTaskTreeMessage.ChangedSidebarFocused({ isFocused })),
			),
		),
		Subscription.make(
			'show-task-phase-labels',
			zustandStream(useSettingsStore, (state) => state.showTaskPhaseLabels).pipe(
				Stream.map((show) => WiredSidebarTaskTreeMessage.ChangedShowTaskPhaseLabels({ show })),
			),
		),
		Subscription.make(
			'expected-scope',
			zustandStream(useSettingsStore, (state) => state._serverSettingsRequestedScope).pipe(
				Stream.map((expectedScope) => WiredSidebarTaskTreeMessage.ChangedExpectedScope({ expectedScope })),
			),
		),
		Subscription.make(
			'onboarding-dismissed-at',
			zustandStream(useSettingsStore, (state) => state.onboardingDismissedAt).pipe(
				Stream.map((dismissedAt) => WiredSidebarTaskTreeMessage.ChangedOnboardingDismissedAt({ dismissedAt })),
			),
		),
		Subscription.make(
			'has-ready-agent',
			zustandStream(useAgentConnectionsStore, (state) =>
				state.agentConnections.some((connection) => connection.status === 'ready'),
			).pipe(Stream.map((hasReadyAgent) => WiredSidebarTaskTreeMessage.ChangedHasReadyAgent({ hasReadyAgent }))),
		),
		Subscription.make(
			'onboarding-settings',
			zustandStream(useSettingsStore, selectOnboardingSettings).pipe(
				Stream.changesWith(sameOnboardingSettings),
				Stream.map((settings) => WiredSidebarTaskTreeMessage.ChangedOnboardingSettings({ settings })),
			),
		),
		Subscription.make(
			'project-onboarding',
			projectOnboardingStream().pipe(
				Stream.map((state) => WiredSidebarTaskTreeMessage.ChangedProjectOnboarding({ state })),
			),
		),
		Subscription.make(
			'github-progress',
			gitHubProgressStream().pipe(
				Stream.map((github) => WiredSidebarTaskTreeMessage.ChangedGitHubProgress({ github })),
			),
		),
		Subscription.make(
			'expanded-task-ids',
			expandedTaskIdsStream.pipe(
				Stream.map((ids) => WiredSidebarTaskTreeMessage.ChangedExpandedTaskIds({ ids })),
			),
		),
		Subscription.make(
			'route-task-id',
			routeTaskIdStream.pipe(
				Stream.map((taskId) => WiredSidebarTaskTreeMessage.ChangedRouteTaskId({ taskId: taskId ?? null })),
			),
		),
		Subscription.make(
			'route-session-id',
			routeSessionIdStream.pipe(
				Stream.map((sessionId) =>
					WiredSidebarTaskTreeMessage.ChangedRouteSessionId({ sessionId: sessionId ?? null }),
				),
			),
		),
		Subscription.make('route-session-task', [model.routeSessionId], ([sessionId]) =>
			routeSessionTaskIdStream(sessionId ?? undefined).pipe(
				Stream.map((taskId) => WiredSidebarTaskTreeMessage.ChangedRouteSessionTaskId({ taskId })),
			),
		),
		Subscription.make(
			'archive-binding',
			archiveBindingStream().pipe(
				Stream.map((binding) => WiredSidebarTaskTreeMessage.ChangedArchiveBinding({ binding })),
			),
		),
		model.isSidebarFocused &&
			Subscription.make('left-nav-hotkeys', [model.archiveBinding], ([binding]) =>
				leftNavHotkeyStream(binding).pipe(
					Stream.map((action) => WiredSidebarTaskTreeMessage.PressedLeftNavHotkey({ action })),
				),
			),
	],
	view: (h, model) => {
		const { paletteIcon, sessionPaletteIcon } = h.props
		const Msg = WiredSidebarTaskTreeMessage
		const { tasks, standaloneSessions, isLoading, isReady } = model.tree
		const totalDraftCount = model.draftTaskCount + model.draftSessionCount
		// Same treatment as the right sidebar: faint foreground tint (theme-reliable, unlike accent) as base, stronger when focused.
		const backgroundClass = model.isSidebarFocused ? 'bg-foreground/6' : 'bg-foreground/3'
		const ownsHorizontalChrome = h.reads.chrome?.ownsHorizontalChrome === true

		const onboardingDismissedForCurrentScope =
			model.expectedScope !== null &&
			model.expectedScope === model.settings.appliedScope &&
			model.onboardingDismissedAt !== null
		const showSidebarOnboarding = isDesktop()
		const baseOnboardingRemaining = getOnboardingProgress({
			deviceSetupOnly: false,
			hasReadyAgent: model.hasReadyAgent,
			firstTaskCompletedAt: model.settings.firstTaskCompletedAt,
			firstStructuredWorkflowCompletedAt: model.settings.firstStructuredWorkflowCompletedAt,
			collaboration: collaborationOf(model.expectedScope, model.settings),
			github: model.github,
		}).remaining
		const onboardingRemaining =
			baseOnboardingRemaining +
			(model.projectOnboarding.enabled && !model.projectOnboarding.hasUsableProject ? 1 : 0)
		const onboardingContent =
			showSidebarOnboarding && !onboardingDismissedForCurrentScope
				? SidebarOnboarding(h, {
						key: `${model.user.userId ?? 'unknown'}:${model.user.dbOrganizationId ?? 'unknown'}`,
						props: {},
						onEmit: {
							RequestedCreateTask: ({ projectId }) => Msg.RequestedCreateFirstTask({ projectId }),
							RequestedCreateWorkflowTask: ({ projectId }) =>
								Msg.RequestedCreateWorkflowTask({ projectId }),
						},
					})
				: null

		const toggleButton = LeftSidebarToggleButton(h, {
			props: { sidebarCollapsed: false },
			onEmit: { RequestedToggleSidebar: () => Msg.RequestedToggleSidebar() },
		})
		const header = SidebarHeaderBar(h, {
			onOpenCommandPalette: Msg.ClickedOpenCommandPalette(),
			onCreateTask: Msg.ClickedCreateTask(),
			leadingAction: [
				(hasMacWindowControls() && !ownsHorizontalChrome ? h.div.class('ml-16') : h.div).children(toggleButton),
			],
		})
		const footer = SidebarFooterBar(h).children(
			h.label
				.attr('for', 'sidebar-phase-labels-switch')
				.class('flex items-center gap-2 uppercase tracking-wide')
				.children(
					Switch(h, {
						checked: model.showTaskPhaseLabels,
						onCheckedChange: (checked) => Msg.ToggledTaskPhaseLabels({ checked }),
					}).attr('id', 'sidebar-phase-labels-switch'),
					h.span.children('Labels'),
				),
			h.span
				.class('ml-auto flex items-center gap-1')
				.children(KeyboardShortcut(h, { size: 'xs' }).children('⌘+B'), h.span.children('toggle')),
		)

		if (isLoading) {
			return SidebarShell(h, { class: backgroundClass }).children(
				header,
				SidebarScrollArea(h).children(
					onboardingContent,
					h.div
						.class('space-y-3 p-3')
						.children(
							h.div
								.class('text-xs font-medium uppercase tracking-wide text-sidebar-foreground/50')
								.children('Loading tasks'),
							h.div
								.class('space-y-2')
								.children(
									LOADING_ROW_KEYS.map((rowKey) =>
										h.div
											.key(rowKey)
											.class('grid grid-cols-[1fr_2.25rem] items-center gap-2 py-1.5')
											.children(
												h.div.class('h-3 animate-pulse bg-sidebar-accent'),
												h.div.class('h-3 animate-pulse bg-sidebar-accent'),
											),
									),
								),
						),
				),
				footer,
			)
		}

		if (isReady && tasks.length === 0 && standaloneSessions.length === 0 && totalDraftCount === 0) {
			return SidebarShell(h, { class: backgroundClass }).children(
				header,
				SidebarScrollArea(h).children(
					onboardingContent,
					h.div
						.class(showSidebarOnboarding && onboardingRemaining > 0 ? 'sr-only' : 'space-y-3 p-3')
						.children(
							h.div
								.class('text-xs font-medium uppercase tracking-wide text-sidebar-foreground/50')
								.children('No sidebar tasks'),
							h.div
								.class(
									'rounded-md border border-dashed border-sidebar-border p-3 text-xs text-sidebar-foreground/60',
								)
								.children('No active tasks or sessions found. Create a task to populate this sidebar.'),
						),
				),
				footer,
			)
		}

		const flatContent = [
			totalDraftCount > 0
				? SidebarSectionHeader(h, {
						icon: 'drafts',
						label: 'Drafts',
						count: totalDraftCount,
						onClick: Msg.ClickedDraftsHeader(),
					})
				: null,
			totalDraftCount > 0 || (tasks.length > 0 && standaloneSessions.length > 0)
				? SidebarSectionHeader(h, { icon: 'tasks', label: 'Tasks', count: tasks.length || undefined })
				: null,
			tasks.length > 0
				? h.ul.class('flex flex-col py-1').children(
						tasks.map((task) =>
							WiredTaskRow(h, {
								key: task.id,
								props: { task, paletteIcon, sessionPaletteIcon },
							}),
						),
					)
				: null,
			standaloneSessions.length > 0
				? (tasks.length > 0 || totalDraftCount > 0 ? h.div.class('mt-4') : h.div).children(
						SidebarSectionHeader(h, {
							icon: 'standalone',
							label: 'Standalone Sessions',
							count: standaloneSessions.length,
						}),
						h.ul.class('flex flex-col').children(
							standaloneSessions.map((session) =>
								WiredSessionRow(h, {
									key: session.id,
									props: { session, paletteIcon: sessionPaletteIcon },
								}),
							),
						),
					)
				: null,
		]

		return h.div
			.class('h-full')
			.onMount(ScrollToFocusedSidebarItem())
			.children(
				SidebarShell(h, { class: backgroundClass }).children(
					header,
					SidebarScrollArea(h).children(onboardingContent, flatContent),
					footer,
				),
			)
	},
})
