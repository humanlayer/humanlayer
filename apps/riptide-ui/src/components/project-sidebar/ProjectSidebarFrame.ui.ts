import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { SidebarFooterBar } from '@humanlayer/ui/components/sidebar/SidebarFooterBar.ui'
import { SidebarHeaderBar } from '@humanlayer/ui/components/sidebar/SidebarHeaderBar.ui'
import { SidebarScrollArea } from '@humanlayer/ui/components/sidebar/SidebarScrollArea.ui'
import { SidebarSectionHeader } from '@humanlayer/ui/components/sidebar/SidebarSectionHeader.ui'
import { SidebarShell } from '@humanlayer/ui/components/sidebar/SidebarShell.ui'
import type { SidebarItem, SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'

import { LeftSidebarToggleButton } from '@/components/app/LeftSidebarToggleButton.ui'
import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { SidebarOnboarding } from '@/components/onboarding/SidebarOnboarding.ui'
import {
	expandedTaskIdsStream,
	focusNext,
	focusPrev,
	jumpFirst,
	jumpLast,
	routeSessionIdStream,
	routeSessionTaskIdStream,
	routeTaskIdStream,
	scrollToFocusedSidebarItemStream,
} from '@/components/sidebar-task-tree/useSidebarNavigation.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { archiveBindingStream } from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { draftSessionsCountStream } from '@/hooks/live-queries/useDraftSessionsCount.ui'
import { draftTasksCountStream } from '@/hooks/live-queries/useDraftTasksCount.ui'
import { useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { type ArchiveKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { archiveSessionAction, archiveTaskAction } from '@/hooks/useArchiveActions.ui'
import { explainArchiveBinding, leaveLeftNavForMain, leftNavHotkeyStream } from '@/hooks/useLeftNavHotkeys.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { hasMacWindowControls } from '@/lib/tauri-chrome'
import { isDesktop } from '@/lib/utils'

import type { ProjectSidebarTask } from './derive-project-sidebar'
import { useProjectTaskDisclosure } from './project-task-disclosure'
import { ProjectSidebarFocusSync } from './ProjectSidebarFocusSync.ui'
import { manualDisclosureStream, projectSidebarNavigationOf } from './useProjectSidebarNavigation.ui'

const TASK_PHASE_LABELS_ID = 'project-sidebar-labels'

// Pointer focus enters LEFT_NAV before selection returns to MAIN. Keep the surface stable through that round trip;
// individual rows convey focus.
const BACKGROUND_CLASS = 'bg-foreground/3'

const LEFT_NAV_ACTIONS = [
	'Escape',
	'FocusNext',
	'FocusPrev',
	'Select',
	'JumpFirst',
	'JumpLast',
	'Expand',
	'Collapse',
	'Archive',
	'ExplainArchiveBinding',
] as const

const ProjectSidebarFrameMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedDraftTaskCount: { count: Schema.Number },
	ChangedDraftSessionCount: { count: Schema.Number },
	ChangedSidebarFocused: { focused: Schema.Boolean },
	ChangedControlFocused: { focused: Schema.Boolean },
	ChangedShowTaskPhaseLabels: { show: Schema.Boolean },
	ChangedShowSidebarOnboarding: { show: Schema.Boolean },
	ChangedArchiveBinding: { binding: opaque<ArchiveKeybinding>() },
	ChangedExpandedTaskIds: { ids: Schema.Array(Schema.String) },
	ChangedManualDisclosure: { manual: opaque<Record<string, boolean>>() },
	ChangedRouteTaskId: { taskId: opaque<string | undefined>() },
	ChangedRouteSessionId: { sessionId: opaque<string | undefined>() },
	ChangedRouteSessionTaskId: { taskId: opaque<string | null | undefined>() },
	PressedLeftNavHotkey: { action: Schema.Literals(LEFT_NAV_ACTIONS) },
	ClickedOpenCommandPalette: {},
	ClickedCreateTask: {},
	ClickedDrafts: {},
	ToggledTaskPhaseLabels: { checked: Schema.Boolean },
	RequestedToggleSidebarButton: {},
	RequestedCreateFirstTask: { projectId: Schema.optional(Schema.String) },
	RequestedCreateWorkflowTask: { projectId: Schema.optional(Schema.String) },
})

const noop = Effect.as(Component.noop)

const OpenCommandPalette = Command.make('app/project-sidebar/OpenCommandPalette', {}, () =>
	Effect.sync(() => {
		useCommandPaletteStore.getState().open()
	}).pipe(noop),
)

const ToggleSidebar = Command.make('app/project-sidebar/ToggleSidebar', {}, () =>
	Effect.sync(() => {
		useSidebarStore.getState().toggleSidebar()
	}).pipe(noop),
)

const GoToNewTask = Command.make('app/project-sidebar/GoToNewTask', {}, () => navigate({ to: '/tasks/new' }).pipe(noop))

// Onboarding actions open Launcher V3 with the matching workflow selected.
const GoToFirstTask = Command.make(
	'app/project-sidebar/GoToFirstTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) => navigate({ to: '/tasks/new', search: { workflow: 'freeform', projectId } }).pipe(noop),
)

const GoToWorkflowTask = Command.make(
	'app/project-sidebar/GoToWorkflowTask',
	{ args: { projectId: Schema.optional(Schema.String) } },
	({ projectId }) =>
		navigate({ to: '/tasks/new', search: { workflow: 'outline_only', showWorkflow: true, projectId } }).pipe(noop),
)

const GoToDrafts = Command.make('app/project-sidebar/GoToDrafts', {}, () =>
	navigate({ to: '/sessions', search: { tab: 'drafts' } }).pipe(noop),
)

// `handleTaskPhaseLabelsChange`: the store follows the switch at once, the server is told, and a failure leaves the store as it was.
const UpdateTaskPhaseLabels = Command.make(
	'app/project-sidebar/UpdateTaskPhaseLabels',
	{ args: { checked: Schema.Boolean } },
	({ checked }) =>
		Effect.suspend(() => {
			useSettingsStore.getState().setShowTaskPhaseLabels(checked)
			useSettingsStore.getState().markMutationInFlight()
			return mutate(
				readApi().queryClient.auth.user.settings.update.mutationOptions({
					onSuccess: (data) => {
						useSettingsStore.setState({ _lastMutationAt: 0 })
						useSettingsStore.getState().applyServerSettings(data)
					},
					onError: () => useSettingsStore.setState({ _lastMutationAt: 0 }),
				}),
				{ showTaskPhaseLabels: checked },
			)
		}).pipe(Effect.ignore, noop),
)

const LeaveLeftNav = Command.make('app/project-sidebar/LeaveLeftNav', {}, () => leaveLeftNavForMain.pipe(noop))

const FocusAdjacent = Command.make(
	'app/project-sidebar/FocusAdjacent',
	{
		args: {
			move: Schema.Literals(['next', 'previous', 'first', 'last']),
			items: opaque<SidebarItem[]>(),
		},
	},
	({ move, items }) => {
		switch (move) {
			case 'next':
				return focusNext(items).pipe(noop)
			case 'previous':
				return focusPrev(items).pipe(noop)
			case 'first':
				return jumpFirst(items).pipe(noop)
			case 'last':
				return jumpLast(items).pipe(noop)
		}
	},
)

const taskIdOfFocused = (item: SidebarItem): string | null => {
	if (item.type === 'task') {
		return item.id
	}
	return item.type === 'session' ? item.taskId : null
}

const ExpandFocused = Command.make('app/project-sidebar/ExpandFocused', {}, () =>
	Effect.sync(() => {
		const item = useFocusStore.getState().focusedSidebarItem
		if (!item) {
			return
		}
		const taskId = taskIdOfFocused(item)
		if (taskId) {
			useProjectTaskDisclosure.getState().setOpen(taskId, true)
		}
	}).pipe(noop),
)

const CollapseFocused = Command.make(
	'app/project-sidebar/CollapseFocused',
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
				useProjectTaskDisclosure.getState().setOpen(taskId, false)
				if (item.type === 'session') {
					useFocusStore.getState().setFocusedSidebarItem({ type: 'task', id: taskId })
				}
			} else {
				useProjectTaskDisclosure.getState().setOpen(taskId, true)
			}
		}).pipe(noop),
)

const SelectFocused = Command.make('app/project-sidebar/SelectFocused', {}, () =>
	Effect.gen(function* () {
		const item = useFocusStore.getState().focusedSidebarItem
		if (!item) {
			return Component.noop
		}
		// The route change is not waited for: focus leaves the sidebar as the navigation starts.
		if (item.type === 'task') {
			yield* Effect.forkDetach(navigate({ to: '/tasks/$taskId', params: { taskId: item.id } }))
		} else {
			yield* Effect.forkDetach(navigate({ to: '/sessions/$sessionId', params: { sessionId: item.id } }))
		}
		yield* Effect.sync(() => focusMainAndReleaseSpatialDomFocus())
		return Component.noop
	}),
)

const ExplainArchiveBinding = Command.make('app/project-sidebar/ExplainArchiveBinding', {}, () =>
	explainArchiveBinding.pipe(noop),
)

// `handleArchiveFocused`: archive the focused task or session when the user owns it, then move focus on.
const ArchiveFocused = Command.make(
	'app/project-sidebar/ArchiveFocused',
	{
		args: {
			tasks: opaque<ProjectSidebarTask[]>(),
			visibleTasks: opaque<ProjectSidebarTask[]>(),
			standaloneSessions: opaque<SidebarSession[]>(),
			routeSessionId: opaque<string | undefined>(),
			navigableItems: opaque<SidebarItem[]>(),
			user: opaque<UserInfoState>(),
		},
	},
	({ tasks, visibleTasks, standaloneSessions, routeSessionId, navigableItems, user }) =>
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
						sessionIds: task.allSessionIds,
					})
				}
			} else {
				const parentTask =
					item.type === 'session' ? visibleTasks.find((task) => task.id === item.taskId) : undefined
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
						if (parentTask) {
							yield* Effect.forkDetach(
								navigate({ to: '/tasks/$taskId', params: { taskId: parentTask.id } }),
							)
						} else {
							yield* Effect.forkDetach(navigate({ to: '/sessions' }))
						}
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

// The sidebar's root element: a control (button, link or switch) holding the focus keeps the list hotkeys off, and the
// focused row scrolls into view. An element takes one mount, so both live here.
const TrackSidebarContainer = Mount.makeStream(
	'app/project-sidebar/TrackSidebarContainer',
	{},
	(container: HTMLElement) =>
		Stream.merge(
			Stream.callback<boolean>((queue) =>
				Effect.acquireRelease(
					Effect.sync(() => {
						const onFocusIn = (event: FocusEvent) => {
							Queue.offerUnsafe(
								queue,
								event.target instanceof HTMLElement &&
									event.target.closest('button, a, [role="switch"]') !== null,
							)
						}
						const onFocusOut = (event: FocusEvent) => {
							if (!(event.relatedTarget instanceof Node && container.contains(event.relatedTarget))) {
								Queue.offerUnsafe(queue, false)
							}
						}
						container.addEventListener('focusin', onFocusIn)
						container.addEventListener('focusout', onFocusOut)
						return () => {
							container.removeEventListener('focusin', onFocusIn)
							container.removeEventListener('focusout', onFocusOut)
						}
					}),
					(stop) => Effect.sync(stop),
				),
			),
			scrollToFocusedSidebarItemStream(container),
		),
)

const INITIAL_USER_INFO: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const showSidebarOnboardingOf = (state: {
	readonly onboardingDismissedAt: unknown
	readonly firstTaskCompletedAt: unknown
	readonly firstStructuredWorkflowCompletedAt: unknown
}): boolean =>
	isDesktop() &&
	state.onboardingDismissedAt === null &&
	(state.firstTaskCompletedAt === null || state.firstStructuredWorkflowCompletedAt === null)

const FrameModel = Schema.Struct({
	userInfo: opaque<UserInfoState>(),
	draftTaskCount: Schema.Number,
	draftSessionCount: Schema.Number,
	isSidebarFocused: Schema.Boolean,
	controlFocused: Schema.Boolean,
	showTaskPhaseLabels: Schema.Boolean,
	showSidebarOnboarding: Schema.Boolean,
	archiveBinding: opaque<ArchiveKeybinding>(),
	expandedTaskIds: Schema.Array(Schema.String),
	manual: opaque<Record<string, boolean>>(),
	routeTaskId: opaque<string | undefined>(),
	routeSessionId: opaque<string | undefined>(),
	sessionTaskId: opaque<string | null | undefined>(),
})

const FrameDef = Html.component({
	name: 'ProjectSidebarFrame',
	props: Schema.Struct({
		tasks: opaque<ProjectSidebarTask[]>(),
		standaloneSessions: opaque<SidebarSession[]>(),
	}),
	model: FrameModel,
	message: ProjectSidebarFrameMessage,
	slots: ['children'],
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
	restore: false,
})

type FrameModelType = typeof FrameModel.Type

// The hook `useProjectSidebarNavigation` derived from the stores and the route.
const navigationOf = (
	model: FrameModelType,
	props: { readonly tasks: ProjectSidebarTask[]; readonly standaloneSessions: SidebarSession[] },
) =>
	projectSidebarNavigationOf({
		tasks: props.tasks,
		standaloneSessions: props.standaloneSessions,
		expandedTaskIds: [...model.expandedTaskIds],
		manual: model.manual,
		routeTaskId: model.routeTaskId,
		sessionTaskId: model.sessionTaskId,
	})

/**
 * The project sidebar's frame: header, scroll area (onboarding card, drafts link, and what the caller puts in it),
 * footer with the phase-labels switch, and the left-nav hotkeys. Draw it as
 * `ProjectSidebarFrame(h, { props: { tasks, standaloneSessions }, slots: { children } })` below the app's
 * `HorizontalTabChrome` (`reads` it optionally: with none, the traffic-light inset applies as it did with no context).
 * `tasks` are the tasks whose groups are open, as the React caller passed them.
 */
export const ProjectSidebarFrame = FrameDef.make({
	init: () => ({
		userInfo: INITIAL_USER_INFO,
		draftTaskCount: 0,
		draftSessionCount: 0,
		isSidebarFocused: useFocusStore.getState().focusedArea === 'LEFT_NAV',
		controlFocused: false,
		showTaskPhaseLabels: useSettingsStore.getState().showTaskPhaseLabels,
		showSidebarOnboarding: showSidebarOnboardingOf(useSettingsStore.getState()),
		archiveBinding: useSettingsStore.getState().archiveKeybinding,
		expandedTaskIds: useSidebarStore.getState().expandedTaskIds,
		manual: useProjectTaskDisclosure.getState().manual,
		routeTaskId: undefined,
		routeSessionId: undefined,
		sessionTaskId: undefined,
	}),
	update: {
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedDraftTaskCount: ($, { count }) => $.evolve({ draftTaskCount: count }),
		ChangedDraftSessionCount: ($, { count }) => $.evolve({ draftSessionCount: count }),
		ChangedSidebarFocused: ($, { focused }) => $.evolve({ isSidebarFocused: focused }),
		ChangedControlFocused: ($, { focused }) => $.evolve({ controlFocused: focused }),
		ChangedShowTaskPhaseLabels: ($, { show }) => $.evolve({ showTaskPhaseLabels: show }),
		ChangedShowSidebarOnboarding: ($, { show }) => $.evolve({ showSidebarOnboarding: show }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ archiveBinding: binding }),
		ChangedExpandedTaskIds: ($, { ids }) => $.evolve({ expandedTaskIds: ids }),
		ChangedManualDisclosure: ($, { manual }) => $.evolve({ manual }),
		ChangedRouteTaskId: ($, { taskId }) => $.evolve({ routeTaskId: taskId }),
		ChangedRouteSessionId: ($, { sessionId }) => $.evolve({ routeSessionId: sessionId }),
		ChangedRouteSessionTaskId: ($, { taskId }) => $.evolve({ sessionTaskId: taskId }),
		PressedLeftNavHotkey: ($, { action }) => {
			const { props, model } = $
			const navigation = navigationOf(model, props)
			switch (action) {
				case 'Escape':
					return $.run(LeaveLeftNav.make({}))
				case 'FocusNext':
					return $.run(FocusAdjacent.make({ move: 'next', items: navigation.navigableItems }))
				case 'FocusPrev':
					return $.run(FocusAdjacent.make({ move: 'previous', items: navigation.navigableItems }))
				case 'Select':
					return $.run(SelectFocused.make({}))
				case 'JumpFirst':
					return $.run(FocusAdjacent.make({ move: 'first', items: navigation.navigableItems }))
				case 'JumpLast':
					return $.run(FocusAdjacent.make({ move: 'last', items: navigation.navigableItems }))
				case 'Expand':
					return $.run(ExpandFocused.make({}))
				case 'Collapse':
					return $.run(
						CollapseFocused.make({ effectiveExpandedTaskIds: navigation.effectiveExpandedTaskIds }),
					)
				case 'Archive':
					return $.run(
						ArchiveFocused.make({
							tasks: props.tasks,
							visibleTasks: navigation.tasks,
							standaloneSessions: props.standaloneSessions,
							routeSessionId: model.routeSessionId,
							navigableItems: navigation.navigableItems,
							user: model.userInfo,
						}),
					)
				case 'ExplainArchiveBinding':
					return $.run(ExplainArchiveBinding.make({}))
			}
		},
		ClickedOpenCommandPalette: ($) => $.run(OpenCommandPalette.make({})),
		ClickedCreateTask: ($) => $.run(GoToNewTask.make({})),
		ClickedDrafts: ($) => $.run(GoToDrafts.make({})),
		ToggledTaskPhaseLabels: ($, { checked }) =>
			$.evolve({ showTaskPhaseLabels: checked }).run(UpdateTaskPhaseLabels.make({ checked })),
		RequestedToggleSidebarButton: ($) => $.run(ToggleSidebar.make({})),
		RequestedCreateFirstTask: ($, { projectId }) => $.run(GoToFirstTask.make({ projectId })),
		RequestedCreateWorkflowTask: ($, { projectId }) => $.run(GoToWorkflowTask.make({ projectId })),
	},
	subscriptions: ({ model }) => {
		const Msg = ProjectSidebarFrameMessage
		const { userId } = model.userInfo
		// Native buttons (including reorder controls) own Enter/Space while tab-focused.
		const leftNavEnabled = model.isSidebarFocused && !model.controlFocused
		return [
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => Msg.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make('draft-tasks', [userId ?? null], ([id]) =>
				draftTasksCountStream(id).pipe(Stream.map((count) => Msg.ChangedDraftTaskCount({ count }))),
			),
			Subscription.make('draft-sessions', [userId ?? null], ([id]) =>
				draftSessionsCountStream(id).pipe(Stream.map((count) => Msg.ChangedDraftSessionCount({ count }))),
			),
			Subscription.make(
				'sidebar-focused',
				zustandStream(useFocusStore, (state) => state.focusedArea === 'LEFT_NAV').pipe(
					Stream.map((focused) => Msg.ChangedSidebarFocused({ focused })),
				),
			),
			Subscription.make(
				'show-task-phase-labels',
				zustandStream(useSettingsStore, (state) => state.showTaskPhaseLabels).pipe(
					Stream.map((show) => Msg.ChangedShowTaskPhaseLabels({ show })),
				),
			),
			Subscription.make(
				'show-sidebar-onboarding',
				zustandStream(useSettingsStore, showSidebarOnboardingOf).pipe(
					Stream.map((show) => Msg.ChangedShowSidebarOnboarding({ show })),
				),
			),
			Subscription.make(
				'archive-binding',
				archiveBindingStream().pipe(Stream.map((binding) => Msg.ChangedArchiveBinding({ binding }))),
			),
			Subscription.make(
				'expanded-task-ids',
				expandedTaskIdsStream.pipe(Stream.map((ids) => Msg.ChangedExpandedTaskIds({ ids }))),
			),
			Subscription.make(
				'manual-disclosure',
				manualDisclosureStream.pipe(Stream.map((manual) => Msg.ChangedManualDisclosure({ manual }))),
			),
			Subscription.make(
				'route-task-id',
				routeTaskIdStream.pipe(Stream.map((taskId) => Msg.ChangedRouteTaskId({ taskId }))),
			),
			Subscription.make(
				'route-session-id',
				routeSessionIdStream.pipe(Stream.map((sessionId) => Msg.ChangedRouteSessionId({ sessionId }))),
			),
			Subscription.make('route-session-task-id', [model.routeSessionId ?? null], ([sessionId]) =>
				routeSessionTaskIdStream(sessionId ?? undefined).pipe(
					Stream.map((taskId) => Msg.ChangedRouteSessionTaskId({ taskId })),
				),
			),
			leftNavEnabled &&
				Subscription.make('left-nav-hotkeys', [model.archiveBinding], ([binding]) =>
					leftNavHotkeyStream(binding).pipe(
						Stream.map((action) => Msg.PressedLeftNavHotkey({ action: action._tag })),
					),
				),
		]
	},
	view: (h, model) => {
		const Msg = ProjectSidebarFrameMessage
		const { navigableItems } = navigationOf(model, h.props)
		const totalDraftCount = model.draftTaskCount + model.draftSessionCount
		const ownsHorizontalChrome = h.reads.chrome?.ownsHorizontalChrome === true
		const leadingBase = h.div
		const leading = hasMacWindowControls() && !ownsHorizontalChrome ? leadingBase.class('ml-16') : leadingBase

		return h.div
			.class('h-full')
			.onMount(TrackSidebarContainer().pipe(Mount.map((focused) => Msg.ChangedControlFocused({ focused }))))
			.children(
				ProjectSidebarFocusSync(h, { key: JSON.stringify(navigableItems), props: { items: navigableItems } }),
				SidebarShell(h, { class: BACKGROUND_CLASS }).children(
					SidebarHeaderBar(h, {
						onOpenCommandPalette: Msg.ClickedOpenCommandPalette(),
						onCreateTask: Msg.ClickedCreateTask(),
						leadingAction: [
							leading.children(
								LeftSidebarToggleButton(h, {
									props: { sidebarCollapsed: false },
									onEmit: { RequestedToggleSidebar: () => Msg.RequestedToggleSidebarButton() },
								}),
							),
						],
					}),
					SidebarScrollArea(h).children(
						model.showSidebarOnboarding
							? SidebarOnboarding(h, {
									props: {},
									onEmit: {
										RequestedCreateTask: ({ projectId }) =>
											Msg.RequestedCreateFirstTask({ projectId }),
										RequestedCreateWorkflowTask: ({ projectId }) =>
											Msg.RequestedCreateWorkflowTask({ projectId }),
									},
								})
							: null,
						totalDraftCount > 0
							? SidebarSectionHeader(h, {
									icon: 'drafts',
									label: 'Drafts',
									count: totalDraftCount,
									onClick: Msg.ClickedDrafts(),
								})
							: null,
						h.slots.children,
					),
					SidebarFooterBar(h).children(
						Switch(h, {
							checked: model.showTaskPhaseLabels,
							onCheckedChange: (checked) => Msg.ToggledTaskPhaseLabels({ checked }),
						}).attr('id', TASK_PHASE_LABELS_ID),
						h.label.attr('for', TASK_PHASE_LABELS_ID).class('uppercase tracking-wide').children('Labels'),
						h.span
							.class('ml-auto flex items-center gap-1')
							.children(KeyboardShortcut(h, { size: 'xs' }).children('⌘+B'), h.span.children('toggle')),
					),
				),
			)
	},
})
