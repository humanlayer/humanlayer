import type { View } from '@effect/ui'
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import type { WorkspaceView } from '@humanlayer/db/utils/workspace-view'
import type { WorkspaceState } from '@humanlayer/schemas/effect/workspace'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer'
import { Card, CardContent } from '@humanlayer/ui/components/card.ui'
import { hasPhaseTip } from '@humanlayer/ui/components/phase-tip-banner'
import { PhaseTipBanner } from '@humanlayer/ui/components/phase-tip-banner.ui'
import { Tabs, TabsContent, TabsRoot, type TabsParts } from '@humanlayer/ui/components/tabs.ui'
import type { Todo } from '@humanlayer/ui/components/todo-widget'
import { TodoWidget } from '@humanlayer/ui/components/todo-widget.ui'
import type { MinimapEvent } from '@humanlayer/ui/components/vertical-minimap'
import { VerticalMinimap } from '@humanlayer/ui/components/vertical-minimap.ui'
import { WorkflowGraphLite, type WorkflowPhase, type WorkflowSession } from '@humanlayer/ui/components/workflow-graph'
import type { WorkspaceTreeNode } from '@humanlayer/ui/components/workspace-tab-pure'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { createElement } from 'react'

import { WiredArtifactsList } from '@/components/WiredArtifactsList.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { OrgMember } from '@/hooks/useOrgMembers'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { cn } from '@/lib/utils'
import type { WorkspaceHostGroup } from '@/lib/workspace-host-groups'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { deriveSidebarTabState, type SidebarGitHubTab } from './sidebar-tab-state'
import { SIDEBAR_NAV_ITEMS, type SidebarTab } from './sidebar-tabs'
import { SidebarArtifactFocusSurface } from './SidebarArtifactFocusSurface.ui'
import {
	SidebarWidgetArtifactViewer,
	SidebarWidgetArtifactViewerEvents,
	SidebarWidgetArtifactViewerProps,
} from './SidebarWidgetArtifactViewer.ui'
import { SidebarWidgetAutoAdvance, type AutoAdvanceStep } from './SidebarWidgetAutoAdvance.ui'
import { SidebarWidgetScratchPad } from './SidebarWidgetScratchPad.ui'
import { SidebarWidgetTabsNav, sidebarWidgetTabEntries } from './SidebarWidgetTabsNav.ui'
import { SidebarWidgetWorkspace, type WorkspaceCurrentUser } from './SidebarWidgetWorkspace.ui'

const EMPTY_DELETED_ARTIFACTS: TaskArtifact[] = []
const EMPTY_WORKSPACE_HOSTS: WorkspaceHostGroup[] = []
const MINIMAP_ONLY_TABS = [{ value: 'minimap' }]

type PresentationHandle = Extract<
	typeof SidebarWidgetArtifactViewerEvents.Type,
	{ readonly _tag: 'RegisteredPresentationHandle' }
>['handle']

// What `useArtifactViewerStore`'s three actions do; the consumer runs them as Commands when it has no callback of its own
// (React: `onArtifactSelect ?? setSelectedArtifactId`, `onArtifactClose ?? clearSelection`, and the view mode always).
export const selectSidebarArtifact = (artifactId: string) =>
	Effect.sync(() => useArtifactViewerStore.getState().setSelectedArtifactId(artifactId))
export const closeSidebarArtifact = () => Effect.sync(() => useArtifactViewerStore.getState().clearSelection())
export const setSidebarArtifactViewMode = (mode: ArtifactViewMode) =>
	Effect.sync(() => useArtifactViewerStore.getState().setViewMode(mode))

export const SidebarWidgetProps = Schema.Struct({
	sessionPresentation: SidebarWidgetArtifactViewerProps.fields.sessionPresentation,
	activeTab: opaque<SidebarTab>(),

	// Minimap.
	events: opaque<ReadonlyArray<MinimapEvent>>(),
	focusedEventId: Schema.NullOr(opaque<string>()),
	isRunning: Schema.optional(Schema.Boolean),
	maxEventIndex: Schema.optional(Schema.Number),

	todos: opaque<ReadonlyArray<Todo>>(),

	// Artifacts.
	artifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	workingDirectory: Schema.optional(Schema.String),
	currentUserId: Schema.optional(Schema.String),
	deletedArtifacts: Schema.optional(opaque<ReadonlyArray<TaskArtifact>>()),
	taskId: Schema.optional(Schema.NullOr(Schema.String)),
	pendingScrollCommentId: Schema.optional(Schema.NullOr(Schema.String)),
	canDeleteArtifacts: Schema.optional(Schema.Boolean),
	segmentByReadWriteEdit: Schema.optional(Schema.Boolean),

	// Workspace. `hasWorkspaceContent` stands for `workspaceContent !== undefined`.
	workspaceState: opaque<WorkspaceState | null>(),
	workspaceView: Schema.optional(opaque<WorkspaceView | null>()),
	workspaceSetup: Schema.optional(opaque<TaskWorkspaceSetupForHost | null>()),
	workspaceHosts: Schema.optional(opaque<ReadonlyArray<WorkspaceHostGroup>>()),
	hasWorkspaceContent: Schema.optional(Schema.Boolean),

	workflowSessions: opaque<ReadonlyArray<WorkflowSession>>(),
	workflowPhases: opaque<ReadonlyArray<WorkflowPhase>>(),

	tipPhase: Schema.optional(Schema.NullOr(Schema.String)),
	githubTab: Schema.optional(Schema.NullOr(opaque<SidebarGitHubTab>())),
	// `children !== undefined`: the caller draws tab bodies (the Changes and Diffs tabs need them).
	hasChildren: Schema.optional(Schema.Boolean),
	hasChangedFiles: Schema.optional(Schema.Boolean),

	// Auto-advance: a step's `*Toggleable` stands for the React `on*Change` callback being given.
	questionsToResearchEnabled: Schema.optional(Schema.Boolean),
	questionsToResearchToggleable: Schema.optional(Schema.Boolean),
	researchToDesignEnabled: Schema.optional(Schema.Boolean),
	researchToDesignToggleable: Schema.optional(Schema.Boolean),
	planToWorktreeEnabled: Schema.optional(Schema.Boolean),
	planToWorktreeToggleable: Schema.optional(Schema.Boolean),
	planAutoAdvanceLabel: Schema.optional(Schema.String),
	planAutoAdvanceTitle: Schema.optional(Schema.String),
	worktreeToImplementationEnabled: Schema.optional(Schema.Boolean),
	worktreeToImplementationToggleable: Schema.optional(Schema.Boolean),
	implementationToPrEnabled: Schema.optional(Schema.Boolean),
	implementationToPrToggleable: Schema.optional(Schema.Boolean),
	isAutoAdvanceDisabled: Schema.optional(Schema.Boolean),

	className: Schema.optional(Schema.String),
	scratchPadStorageKey: Schema.String,
	scratchPadEnabled: Schema.Boolean,
})
type Props = typeof SidebarWidgetProps.Type

export const SidebarWidgetEvents = UiSchema.TaggedEnum({
	// `onTabChange`.
	RequestedTab: { tab: opaque<SidebarTab>() },
})

const SidebarWidgetMessage = UiSchema.TaggedEnum({
	ChangedSelectedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedViewMode: { mode: opaque<ArtifactViewMode>() },
	ChangedDiffViewerEnabled: { enabled: Schema.Boolean },
	ChangedRightPaneFocused: { focused: Schema.Boolean },
	ChangedMembersMap: { membersMap: opaque<ReadonlyMap<string, OrgMember>>() },
	ChangedCurrentUser: { user: opaque<WorkspaceCurrentUser | null>() },
	SelectedTab: { value: Schema.String },
})

const SidebarWidgetModel = Schema.Struct({
	// What `useArtifactViewerStore()`, `useSettingsStore` and `useFocusStore` gave the widget.
	selectedArtifactId: Schema.NullOr(Schema.String),
	viewMode: opaque<ArtifactViewMode>(),
	diffViewerEnabled: Schema.Boolean,
	isRightPaneFocused: Schema.Boolean,
	// What `useOrgMembers()` and `useAuth()` gave the workspace tab; read only while that tab is drawn.
	membersMap: opaque<ReadonlyMap<string, OrgMember>>(),
	currentUser: opaque<WorkspaceCurrentUser | null>(),
})
type Model = typeof SidebarWidgetModel.Type

const tabOf = (value: string): SidebarTab | undefined => SIDEBAR_NAV_ITEMS.find((item) => item.value === value)?.value

const hasAutoAdvanceOf = (props: Props): boolean =>
	[
		props.questionsToResearchToggleable,
		props.researchToDesignToggleable,
		props.planToWorktreeToggleable,
		props.worktreeToImplementationToggleable,
		props.implementationToPrToggleable,
	].some((toggleable) => toggleable === true)

const deriveState = (props: Props, model: Model) => {
	const deletedArtifacts = props.deletedArtifacts ?? EMPTY_DELETED_ARTIFACTS
	const selectedArtifactExists =
		props.artifacts.some((artifact) => artifact.id === model.selectedArtifactId) ||
		deletedArtifacts.some((artifact) => artifact.id === model.selectedArtifactId)
	// The session has already validated this review's task ownership; its dropdown query may lag a direct fullscreen entry.
	const sessionReview = props.sessionPresentation !== undefined
	const hasAutoAdvance = hasAutoAdvanceOf(props)
	const tabState = deriveSidebarTabState({
		activeTab: props.sessionPresentation?.isFullscreen === true ? 'artifacts' : props.activeTab,
		diffViewerEnabled: model.diffViewerEnabled,
		scratchPadEnabled: props.scratchPadEnabled,
		hasGithubPanel: Boolean(props.githubTab),
		githubFailingChecks: props.githubTab?.failingCheckCount,
		githubAttention: props.githubTab?.attention,
		hasDiffChildren: props.hasChildren === true,
		hasChangedFiles: props.hasChangedFiles ?? false,
		taskId: props.taskId,
		todoCount: props.todos.length,
		artifactCount: sessionReview ? Math.max(1, props.artifacts.length) : props.artifacts.length,
		workflowPhaseCount: props.workflowPhases.length,
		hasPhaseTip: hasPhaseTip(props.tipPhase),
		hasAutoAdvance,
		workspaceState: props.workspaceState,
		workspaceView: props.workspaceView,
		workspaceSetup: props.workspaceSetup,
		workspaceHosts: props.workspaceHosts === undefined ? EMPTY_WORKSPACE_HOSTS : [...props.workspaceHosts],
		hasWorkspaceContent: props.hasWorkspaceContent === true,
	})
	return {
		...tabState,
		hasAutoAdvance,
		deletedArtifacts,
		selectedArtifactId: selectedArtifactExists || sessionReview ? model.selectedArtifactId : null,
		// Borderless sidebar: a faint foreground tint separates it from the main content, a stronger one marks focus.
		backgroundClass: model.isRightPaneFocused ? 'bg-foreground/6' : 'bg-foreground/3',
		// The workspace tab's own reads (`useOrgMembers`, `useAuth`) only exist while its default body is drawn.
		drawsWorkspaceHosts:
			!tabState.isMinimapOnly && tabState.visibility.workspace && props.hasWorkspaceContent !== true,
	}
}

const sameUser = (left: WorkspaceCurrentUser | null, right: WorkspaceCurrentUser | null) =>
	left?.id === right?.id && left?.profilePictureUrl === right?.profilePictureUrl

const tabEntriesOf = (state: ReturnType<typeof deriveState>) => {
	if (state.isMinimapOnly) {
		return MINIMAP_ONLY_TABS
	}
	// React force-mounted the GitHub body so its sections keep reporting for the tab badge while the tab is shut.
	return sidebarWidgetTabEntries(state.navItems).map((entry) =>
		entry.value === 'github' ? { value: entry.value, keepMounted: true } : entry,
	)
}

// The headless owner of the sidebar widget: it holds what React read from the artifact viewer, settings and focus stores, the
// workspace tab's reads, and the tabs' controlled value. `SidebarWidgetView` draws it inside the owner's closure:
//   SidebarWidget(h, { props, onEmit: { RequestedTab: ({ tab }) => Msg }, view: (sidebar) => SidebarWidgetView(h, sidebar, input) })
// Every callback the React widget took is a message the caller owns, in `input` of the view (see `SidebarWidgetViewInput`).
export const SidebarWidget = Html.component({
	name: 'SidebarWidget',
	props: SidebarWidgetProps,
	model: SidebarWidgetModel,
	message: SidebarWidgetMessage,
	events: SidebarWidgetEvents,
	restore: false,
}).make({
	init: () => ({
		selectedArtifactId: useArtifactViewerStore.getState().selectedArtifactId,
		viewMode: useArtifactViewerStore.getState().viewMode,
		diffViewerEnabled: useSettingsStore.getState().diffViewerEnabled,
		isRightPaneFocused: useFocusStore.getState().focusedArea === FOCUSED_AREAS.RIGHT_PANE,
		membersMap: new Map<string, OrgMember>(),
		currentUser: null,
	}),
	update: {
		ChangedSelectedArtifactId: ($, { artifactId }) => $.evolve({ selectedArtifactId: artifactId }),
		ChangedViewMode: ($, { mode }) => $.evolve({ viewMode: mode }),
		ChangedDiffViewerEnabled: ($, { enabled }) => $.evolve({ diffViewerEnabled: enabled }),
		ChangedRightPaneFocused: ($, { focused }) => $.evolve({ isRightPaneFocused: focused }),
		ChangedMembersMap: ($, { membersMap }) => $.evolve({ membersMap }),
		ChangedCurrentUser: ($, { user }) => $.evolve({ currentUser: user }),
		SelectedTab: ($, { value }) => {
			const tab = tabOf(value)
			return tab === undefined ? $.model : $.emit(SidebarWidgetEvents.RequestedTab({ tab }))
		},
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'selected-artifact-id',
			zustandStream(useArtifactViewerStore, (state) => state.selectedArtifactId).pipe(
				Stream.map((artifactId) => SidebarWidgetMessage.ChangedSelectedArtifactId({ artifactId })),
			),
		),
		Subscription.make(
			'view-mode',
			zustandStream(useArtifactViewerStore, (state) => state.viewMode).pipe(
				Stream.map((mode) => SidebarWidgetMessage.ChangedViewMode({ mode })),
			),
		),
		Subscription.make(
			'diff-viewer-enabled',
			zustandStream(useSettingsStore, (state) => state.diffViewerEnabled).pipe(
				Stream.map((enabled) => SidebarWidgetMessage.ChangedDiffViewerEnabled({ enabled })),
			),
		),
		Subscription.make(
			'right-pane-focused',
			zustandStream(useFocusStore, (state) => state.focusedArea === FOCUSED_AREAS.RIGHT_PANE).pipe(
				Stream.map((focused) => SidebarWidgetMessage.ChangedRightPaneFocused({ focused })),
			),
		),
		deriveState(props, model).drawsWorkspaceHosts &&
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(
					Stream.map(({ membersMap }) => SidebarWidgetMessage.ChangedMembersMap({ membersMap })),
				),
			),
		deriveState(props, model).drawsWorkspaceHosts &&
			Subscription.make(
				'current-user',
				bridgeStream(AuthBridge).pipe(
					Stream.map(({ user }): WorkspaceCurrentUser | null =>
						user ? { id: user.id, profilePictureUrl: user.profilePictureUrl } : null,
					),
					Stream.changesWith(sameUser),
					Stream.map((user) => SidebarWidgetMessage.ChangedCurrentUser({ user })),
				),
			),
	],
	parts: (p, model) => {
		const state = deriveState(p.props, model)
		return p.child(Tabs, {
			props: {
				value: state.isMinimapOnly ? 'minimap' : state.effectiveTab,
				tabs: tabEntriesOf(state),
			},
			onEmit: { Selected: ({ value }) => SidebarWidgetMessage.SelectedTab({ value }) },
			parts: (tabs) => ({
				tabs,
				props: p.props,
				state,
				viewMode: model.viewMode,
				membersMap: model.membersMap,
				currentUser: model.currentUser,
			}),
		})
	},
})

export interface SidebarWidgetParts {
	readonly tabs: TabsParts
	readonly props: Props
	readonly state: ReturnType<typeof deriveState>
	readonly viewMode: ArtifactViewMode
	readonly membersMap: ReadonlyMap<string, OrgMember>
	readonly currentUser: WorkspaceCurrentUser | null
}

type Content<Msg> = View.Content<Msg, never>

// The messages and caller content of the widget. The React callbacks are messages here; the three artifact ones have store
// fallbacks in React, so the caller maps them (`selectSidebarArtifact`, `closeSidebarArtifact`, `setSidebarArtifactViewMode`).
export interface SidebarWidgetViewInput<Msg> {
	readonly onEventClick?: ((eventId: string) => Msg | undefined) | undefined
	readonly onArtifactClick?: ((artifactId: string) => Msg | undefined) | undefined
	readonly onArtifactSelect: (artifactId: string) => Msg | undefined
	readonly onArtifactClose: Msg | undefined
	readonly onArtifactViewMode: (mode: ArtifactViewMode) => Msg | undefined
	readonly onDeletedArtifactClick?: ((artifactId: string) => Msg | undefined) | undefined
	readonly onArtifactScrollComplete?: Msg | undefined
	readonly onEnterPresentation?: Msg | undefined
	readonly onExitPresentation?: Msg | undefined
	readonly onRegisterPresentationHandle?: ((handle: PresentationHandle) => Msg | undefined) | undefined
	// `copyWorkspaceDirectory(node)` is the Command the caller runs for this message.
	readonly onCopyWorkspaceNode: (node: WorkspaceTreeNode) => Msg
	readonly onTipDontShowAgain?: Msg | undefined
	readonly onScratchPadCycleForward: Msg | undefined
	readonly onScratchPadCycleBackward: Msg | undefined
	// React's own callback: the workflow graph is a React surface, which calls it directly. Navigate from it.
	readonly onWorkflowSessionClick?: ((sessionId: string) => void) | undefined
	readonly onAutoAdvanceToggle: (step: typeof AutoAdvanceStep.Type, enabled: boolean) => Msg | undefined
	// `workspaceContent`, `workspaceSetupContent` and `workspaceHostAction`.
	readonly workspaceContent?: Content<Msg> | undefined
	readonly workspaceSetupContent?: ((hostId: string, localPath: string) => Content<Msg> | undefined) | undefined
	readonly workspaceHostAction?: ((hostId: string) => Content<Msg> | undefined) | undefined
	// `children`: the caller's tab bodies, drawn with the owner's tab parts (`WiredGitHubTab(h, tabs, ...)`).
	readonly children?: ((tabs: TabsParts) => Content<Msg> | View.Children<Msg, never>) | undefined
}

const PANEL_CLASS = 'flex-1 min-h-0 overflow-hidden mt-0'

// A panel only for a tab the owner lists; Radix drew nothing for a value that has no trigger and is never active.
const panelOf = <Msg>(h: Html.H<Msg>, sidebar: SidebarWidgetParts, value: string, className: string) =>
	sidebar.tabs.entries.some((entry) => entry.value === value)
		? TabsContent(h, sidebar.tabs, { value, class: className })
		: undefined

const minimapOf = <Msg>(h: Html.H<Msg>, sidebar: SidebarWidgetParts, input: SidebarWidgetViewInput<Msg>) => {
	const { props } = sidebar
	return VerticalMinimap(h, {
		props: {
			events: props.events,
			workingDirectory: props.workingDirectory,
			focusedEventId: props.focusedEventId,
			isRunning: props.isRunning,
			maxEventIndex: props.maxEventIndex,
		},
		onEmit: { Picked: ({ eventId }) => input.onEventClick?.(eventId) },
	})
}

const artifactsBodyOf = <Msg>(h: Html.H<Msg>, sidebar: SidebarWidgetParts, input: SidebarWidgetViewInput<Msg>) => {
	const { props, state } = sidebar
	const selectedArtifactId = state.selectedArtifactId
	const { taskId } = props
	if (selectedArtifactId && taskId && state.effectiveTab === 'artifacts') {
		return SidebarWidgetArtifactViewer(h, {
			key: selectedArtifactId,
			props: {
				sessionPresentation: props.sessionPresentation,
				artifacts: props.artifacts,
				selectedArtifactId,
				artifactViewMode: sidebar.viewMode,
				taskId,
				pendingScrollCommentId: props.pendingScrollCommentId,
			},
			onEmit: {
				RequestedClose: () => input.onArtifactClose,
				RequestedSelectArtifact: ({ id }) => input.onArtifactSelect(id),
				RequestedViewMode: ({ mode }) => input.onArtifactViewMode(mode),
				RequestedEnterPresentation: () => input.onEnterPresentation,
				RequestedExitPresentation: () => input.onExitPresentation,
				RegisteredPresentationHandle: ({ handle }) => input.onRegisterPresentationHandle?.(handle),
				FinishedCommentScroll: () => input.onArtifactScrollComplete,
			},
		})
	}
	if (!taskId) {
		return null
	}
	return SidebarArtifactFocusSurface(h).children(
		h.div.class('flex-1 min-h-0 overflow-hidden').children(
			WiredArtifactsList(h, {
				props: {
					artifacts: props.artifacts,
					taskId,
					currentUserId: props.currentUserId,
					deletedArtifacts: state.deletedArtifacts,
					segmentByReadWriteEdit: props.segmentByReadWriteEdit ?? true,
					canDeleteAnyArtifact: props.canDeleteArtifacts,
				},
				onEmit: {
					// `onArtifactClick ?? onArtifactSelect`.
					RequestedOpenArtifact: ({ artifactId }) =>
						input.onArtifactClick === undefined
							? input.onArtifactSelect(artifactId)
							: input.onArtifactClick(artifactId),
					RequestedOpenDeletedArtifact: ({ artifactId }) => input.onDeletedArtifactClick?.(artifactId),
				},
			}),
		),
	)
}

const workspaceBodyOf = <Msg>(h: Html.H<Msg>, sidebar: SidebarWidgetParts, input: SidebarWidgetViewInput<Msg>) =>
	input.workspaceContent ??
	SidebarWidgetWorkspace(h, {
		hosts: sidebar.state.workspaceHosts,
		membersMap: sidebar.membersMap,
		currentUser: sidebar.currentUser,
		onCopyNode: input.onCopyWorkspaceNode,
		renderHostAction: input.workspaceHostAction,
		children: input.workspaceSetupContent,
	})

const optionalPanelsOf = <Msg>(h: Html.H<Msg>, sidebar: SidebarWidgetParts, input: SidebarWidgetViewInput<Msg>) => {
	const { props, state } = sidebar
	const { visibility } = state
	return [
		visibility.tips && props.tipPhase
			? panelOf(h, sidebar, 'tips', PANEL_CLASS)?.children(
					PhaseTipBanner(h, { phase: props.tipPhase, onDontShowAgain: input.onTipDontShowAgain }),
				)
			: null,
		props.scratchPadEnabled
			? panelOf(h, sidebar, 'scratch-pad', PANEL_CLASS)?.children(
					SidebarWidgetScratchPad(h, {
						key: props.scratchPadStorageKey,
						props: { storageKey: props.scratchPadStorageKey },
						onEmit: {
							RequestedCycleForward: () => input.onScratchPadCycleForward,
							RequestedCycleBackward: () => input.onScratchPadCycleBackward,
						},
					}),
				)
			: null,
		visibility.graph
			? panelOf(h, sidebar, 'graph', PANEL_CLASS)?.children(
					h.div.class('h-full min-h-0 overflow-hidden').onMount(
						MountReact({
							render: () =>
								createElement(WorkflowGraphLite, {
									sessions: [...props.workflowSessions],
									phases: [...props.workflowPhases],
									direction: 'TB',
									fullscreenDirection: 'LR',
									controlsLayout: 'vertical-fullscreen-first',
									controlsPosition: 'top-right',
									onSessionClick: input.onWorkflowSessionClick,
								}),
						}),
					),
				)
			: null,
		visibility.todos
			? panelOf(h, sidebar, 'todos', PANEL_CLASS)?.children(TodoWidget(h, { todos: props.todos }))
			: null,
		state.hasAutoAdvance
			? panelOf(h, sidebar, 'auto-advance', PANEL_CLASS)?.children(
					SidebarWidgetAutoAdvance(h, {
						props: {
							questionsToResearchEnabled: props.questionsToResearchEnabled ?? false,
							questionsToResearchToggleable: props.questionsToResearchToggleable === true,
							researchToDesignEnabled: props.researchToDesignEnabled ?? false,
							researchToDesignToggleable: props.researchToDesignToggleable === true,
							planToWorktreeEnabled: props.planToWorktreeEnabled ?? false,
							planToWorktreeToggleable: props.planToWorktreeToggleable === true,
							planAutoAdvanceLabel: props.planAutoAdvanceLabel,
							planAutoAdvanceTitle: props.planAutoAdvanceTitle,
							worktreeToImplementationEnabled: props.worktreeToImplementationEnabled ?? false,
							worktreeToImplementationToggleable: props.worktreeToImplementationToggleable === true,
							implementationToPrEnabled: props.implementationToPrEnabled ?? false,
							implementationToPrToggleable: props.implementationToPrToggleable === true,
							isDisabled: props.isAutoAdvanceDisabled,
						},
						onEmit: { ToggledAutoAdvance: ({ step, enabled }) => input.onAutoAdvanceToggle(step, enabled) },
					}),
				)
			: null,
	]
}

// The widget's markup, for the closure of `SidebarWidget(h, { ..., view: (sidebar) => SidebarWidgetView(h, sidebar, input) })`.
export const SidebarWidgetView = <Msg>(
	h: Html.H<Msg>,
	sidebar: SidebarWidgetParts,
	input: SidebarWidgetViewInput<Msg>,
) => {
	const { props, state, tabs } = sidebar
	if (state.isMinimapOnly) {
		return Card(h, {
			class: cn(
				'flex h-full min-h-0 flex-col rounded-none border-0 pb-0!',
				state.backgroundClass,
				props.className,
			),
		})
			.attr('data-focus-area', FOCUSED_AREAS.RIGHT_PANE)
			.children(
				CardContent(h, { class: 'flex flex-col flex-1 min-h-0 overflow-hidden p-0' }).children(
					h.div.class('min-h-0 flex-1 p-2').children(minimapOf(h, sidebar, input)),
					// A tab whose body reports whether it has anything to show can only do so while mounted.
					TabsRoot(h, tabs, { class: 'hidden' }).children(input.children?.(tabs)),
				),
			)
	}

	return Card(h, {
		class: cn(
			'w-full overflow-hidden flex flex-col h-full min-h-0 rounded-none border-0',
			state.backgroundClass,
			props.className,
		),
	})
		.attr('data-focus-area', FOCUSED_AREAS.RIGHT_PANE)
		.style({ paddingBottom: '0' })
		.children(
			CardContent(h, { class: 'flex flex-col flex-1 min-h-0 overflow-hidden p-0' }).children(
				TabsRoot(h, tabs, { class: 'flex flex-col flex-1 min-h-0 p-2' }).children(
					h.div
						.class('mb-1 flex min-w-0 items-center justify-between')
						.children(SidebarWidgetTabsNav(h, tabs, { items: state.navItems })),
					panelOf(h, sidebar, 'minimap', PANEL_CLASS)?.children(minimapOf(h, sidebar, input)),
					state.visibility.artifacts
						? panelOf(
								h,
								sidebar,
								'artifacts',
								'flex-1 min-h-0 overflow-hidden mt-0 flex flex-col',
							)?.children(artifactsBodyOf(h, sidebar, input))
						: null,
					input.children?.(tabs),
					state.visibility.workspace
						? panelOf(h, sidebar, 'workspace', PANEL_CLASS)?.children(workspaceBodyOf(h, sidebar, input))
						: null,
					optionalPanelsOf(h, sidebar, input),
				),
			),
		)
}
