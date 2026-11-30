import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer'
import { TabsContent } from '@humanlayer/ui/components/tabs.ui'
import type { WorkflowSession } from '@humanlayer/ui/components/workflow-graph'
import type { WorkspaceTreeNode } from '@humanlayer/ui/components/workspace-tab-pure'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { TaskDiffChangesContent } from '@/components/diffs/TaskDiffChangesContent.ui'
import { TaskDiffReviewWorkspace } from '@/components/diffs/TaskDiffReviewWorkspace.ui'
import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { pullRequestScopeKey } from '@/components/github/pull-request-branch'
import { WiredGitHubTab } from '@/components/github/WiredGitHubTab.ui'
import { focusMainAndReleaseSpatialDomFocus, focusRightPaneSurface } from '@/components/keyboard-focus-transfer'
import {
	ProjectWorkspaceAttentionMonitor,
	WiredProjectWorkspaceTab,
} from '@/components/project-workspace/WiredProjectWorkspaceTab.ui'
import { RightPaneControllerRegistration } from '@/components/RightPaneControllerRegistration.ui'
import { RightSidebarToggleButton } from '@/components/sidebar-widget/RightSidebarToggleButton.ui'
import { getVisibleSidebarTabs, type SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { SidebarWidget, SidebarWidgetView } from '@/components/sidebar-widget/SidebarWidget.ui'
import { AutoAdvanceStep } from '@/components/sidebar-widget/SidebarWidgetAutoAdvance.ui'
import { SidebarWidgetHeaderStrip } from '@/components/sidebar-widget/SidebarWidgetHeaderStrip.ui'
import { copyWorkspaceDirectory } from '@/components/sidebar-widget/SidebarWidgetWorkspace.ui'
import { WiredWorkspaceSetupStatus } from '@/components/task-detail/WiredWorkspaceSetupStatus.ui'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import {
	countGitHubPanelFailingChecks,
	type GitHubPanelAttention,
	useGitHubPanelStore,
} from '@/hooks/stores/githubPanelStore'
import { gitHubPanelAttentionStream, gitHubPanelFailingChecksStream } from '@/hooks/stores/githubPanelStore.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { TaskDiffVisibilityStore } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { taskAutoAdvanceToggles } from '@/hooks/task-detail/useTaskAutoAdvanceToggles.ui'
import type { TaskDetailTask } from '@/hooks/task-detail/useTaskDetailData'
import type { LoadedTaskDetailPageState } from '@/hooks/task-detail/useTaskDetailPageState'
import { taskWorkflowInfo } from '@/hooks/task-detail/useTaskWorkflowInfo.ui'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'
import { sidebarCycleHotkeyStream, sidebarCycleStepOf } from '@/hooks/useSidebarCycleHotkeys.ui'
import {
	taskSettingsActionsOf,
	taskSettingsOf,
	type TaskUserSettingsRow,
	taskUserSettingsStream,
} from '@/hooks/useTaskSettings.ui'
import { deriveWorkspaceHostGroups } from '@/lib/workspace-host-groups'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

type UserSettingsRead = Stream.Success<ReturnType<typeof taskUserSettingsStream>>
type Visible = Parameters<typeof getVisibleSidebarTabs>[0]

const CYCLE_SCOPES = [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL, HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW]

/**
 * The sidebar panel's entry in the page's resizable group: `ResizablePanel(h, group, { id: 'sidebar' })` draws it and
 * `TaskSidebarPanel` goes inside. `reportsResize` stands for the panel's `onResize`: the page maps the group's
 * `ResizedPanel({ panel: 'sidebar', asPercentage })` to `handleRightSidebarResize(asPercentage)`.
 */
export const TASK_SIDEBAR_PANEL_CONFIG = {
	id: 'sidebar',
	defaultSize: '20%',
	collapsible: true,
	collapsedSize: 0,
	reportsResize: true,
} as const

export const TaskSidebarPanelProps = Schema.Struct({
	taskId: Schema.String,
	// `taskDetail.task`, `taskDetail.data` and `taskDetail.sessionsTable.editingSessionId`.
	task: opaque<TaskDetailTask>(),
	data: opaque<LoadedTaskDetailPageState['data']>(),
	editingSessionId: Schema.NullOr(Schema.String),
	taskDiffReview: opaque<TaskDiffReviewModel>(),
	suppressWorkspaceSetupAutoOpen: Schema.optional(Schema.Boolean),
	// What the sidebar read of `artifactPanel`. `isSidebarCollapsed` is the panel's `isCollapsed()` (or the store's size),
	// read at the moment of a cycle.
	sidebarTab: opaque<SidebarTab>(),
	selectedArtifactId: Schema.NullOr(Schema.String),
	sidebarArtifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	deletedArtifacts: opaque<ReadonlyArray<TaskArtifact>>(),
	hasUserChosenSidebarTab: Schema.Boolean,
	pendingScrollCommentId: Schema.NullOr(Schema.String),
	rightSidebarMode: Schema.Literals(['normal', 'artifact']),
	isSidebarCollapsed: opaque<() => boolean>(),
})
type Props = typeof TaskSidebarPanelProps.Type

// Each is an `artifactPanel` handler the page owns and runs.
export const TaskSidebarPanelEvents = UiSchema.TaggedEnum({
	// `handleSidebarTabChange(tab)`.
	RequestedChangeSidebarTab: { tab: opaque<SidebarTab>() },
	// `handleWorkspaceFocus()`.
	RequestedFocusWorkspace: {},
	// `handleArtifactClick(artifactId)`.
	RequestedOpenArtifact: { artifactId: Schema.String },
	// `handleArtifactPanelClose()`.
	RequestedCloseArtifactPanel: {},
	// `collapseSidebar()`.
	RequestedCollapseSidebar: {},
	// `expandSidebar()`.
	RequestedExpandSidebar: {},
	// `setPendingScrollCommentId(null)`.
	RequestedClearPendingScroll: {},
})
type Events = typeof TaskSidebarPanelEvents.Type

const Direction = Schema.Literals(['forward', 'backward'])
const Placement = Schema.Literals(['sidebar', 'primary'])

const TaskSidebarPanelMessage = UiSchema.TaggedEnum({
	ChangedDiffViewerEnabled: { enabled: Schema.Boolean },
	ChangedScratchPadEnabled: { enabled: Schema.Boolean },
	ChangedHasGitHubTab: { hasGithubTab: Schema.Boolean },
	ChangedGitHubFailingChecks: { count: Schema.Number },
	ChangedGitHubAttention: { attention: Schema.NullOr(opaque<GitHubPanelAttention>()) },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserSettings: { read: opaque<UserSettingsRead>() },
	CompletedInitialCommit: {},
	PickedSidebarTab: { tab: opaque<SidebarTab>() },
	PickedArtifact: { artifactId: Schema.String },
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	ClickedCloseArtifact: {},
	ClickedToggleSidebar: {},
	FinishedCommentScroll: {},
	CopiedWorkspaceNode: { node: opaque<WorkspaceTreeNode>() },
	ToggledAutoAdvance: { step: AutoAdvanceStep, enabled: Schema.Boolean },
	RequestedCycleSidebar: { direction: Direction },
	RequestedExpandPane: {},
	NeedsWorkspaceAttention: {},
	RequestedOpenDiffPlacement: { placement: Placement },
	RequestedCloseDiffReview: {},
	RequestedOpenDiffFullscreen: {},
})

// `useMountEffect(() => setInitialCommitDone(true))`: the boundary below activates one commit after the first, so it pushes
// above the page's TASK_DETAIL boundary.
const WaitForInitialCommit = Command.make('app/task-detail/WaitForSidebarInitialCommit', { args: {} }, () =>
	Effect.sleep(0).pipe(Effect.as(TaskSidebarPanelMessage.CompletedInitialCommit())),
)

// What `handleSidebarTabChange` did around the page's own handler: clear the GitHub attention dot when the GitHub tab is
// opened or left, and keep the diff review's sidebar placement in step with the Diffs tab.
const ChangeSidebarTabEffects = Command.make(
	'app/task-detail/ChangeSidebarTabEffects',
	{
		args: {
			tab: opaque<SidebarTab>(),
			previousTab: opaque<SidebarTab>(),
			githubScopeKey: Schema.String,
			review: opaque<TaskDiffReviewModel>(),
		},
	},
	({ tab, previousTab, githubScopeKey, review }) =>
		Effect.sync(() => {
			if (tab === 'github' || previousTab === 'github') {
				useGitHubPanelStore.getState().clearAttention(githubScopeKey)
			}
			if (tab === 'diffs') {
				review.openSidebar()
			} else if (review.activePlacement === 'sidebar') {
				review.closeSidebar()
			}
		}).pipe(Effect.as(Component.noop)),
)

const CloseDiffReviewSidebar = Command.make(
	'app/task-detail/CloseDiffReviewSidebar',
	{ args: { review: opaque<TaskDiffReviewModel>() } },
	({ review }) =>
		Effect.sync(() => {
			review.closeSidebar()
		}).pipe(Effect.as(Component.noop)),
)

const OpenDiffReviewFullscreen = Command.make(
	'app/task-detail/OpenDiffReviewFullscreen',
	{ args: { review: opaque<TaskDiffReviewModel>() } },
	({ review }) =>
		Effect.sync(() => {
			review.openFullscreen()
		}).pipe(Effect.as(Component.noop)),
)

const FocusSidebarPane = Command.make('app/task-detail/FocusSidebarPane', { args: {} }, () =>
	Effect.sync(() => {
		useFocusStore.getState().focusRightPane()
		requestAnimationFrame(() => focusRightPaneSurface())
	}).pipe(Effect.as(Component.noop)),
)

const FocusMainPane = Command.make('app/task-detail/FocusMainPane', { args: {} }, () =>
	Effect.sync(() => {
		focusMainAndReleaseSpatialDomFocus()
	}).pipe(Effect.as(Component.noop)),
)

const CopyWorkspaceNode = Command.make(
	'app/task-detail/CopyWorkspaceNode',
	{ args: { node: opaque<WorkspaceTreeNode>() } },
	({ node }) => copyWorkspaceDirectory(node).pipe(Effect.as(Component.noop)),
)

// `onArtifactViewModeChange={setViewMode}`: the widget wrote the shared viewer store.
const SetArtifactViewMode = Command.make(
	'app/task-detail/SetSidebarArtifactViewMode',
	{ args: { mode: opaque<ArtifactViewMode>() } },
	({ mode }) =>
		Effect.sync(() => {
			useArtifactViewerStore.getState().setViewMode(mode)
		}).pipe(Effect.as(Component.noop)),
)

type AutoAdvanceToggles = ReturnType<typeof taskAutoAdvanceToggles>

const autoAdvanceHandlerOf = (toggles: AutoAdvanceToggles, step: typeof AutoAdvanceStep.Type) => {
	switch (step) {
		case 'questionsToResearch':
			return toggles.handleAutoAdvanceToggle
		case 'researchToDesign':
			return toggles.handleResearchToDesignToggle
		case 'planToWorktree':
			return toggles.handlePlanToWorktreeToggle
		case 'worktreeToImplementation':
			return toggles.handleWorktreeToImplementationToggle
		case 'implementationToPr':
			return toggles.handleImplementationToPrToggle
	}
}

// `useTaskSettings` made the optimistic action from the sync context and the user's settings row; the handler optimistically
// updates the setting and toasts on failure.
const ToggleAutoAdvance = Command.make(
	'app/task-detail/ToggleSidebarAutoAdvance',
	{
		args: {
			task: opaque<TaskDetailTask>(),
			userId: Schema.NullOr(Schema.String),
			userSettings: opaque<TaskUserSettingsRow | undefined>(),
			step: AutoAdvanceStep,
			enabled: Schema.Boolean,
		},
	},
	({ task, userId, userSettings, step, enabled }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			if (sync === null) {
				return Effect.die(new Error('useSync must be used within a SyncProvider'))
			}
			const { updateAutoAdvance } = taskSettingsActionsOf({
				task,
				userId: userId ?? undefined,
				userSettings,
				taskUserSettingsCollection: sync.taskUserSettingsCollection,
				tasksCollection: sync.tasksCollection,
				api: { tasks: readApi().client.tasks },
			})
			const handler = autoAdvanceHandlerOf(taskAutoAdvanceToggles({ task, updateAutoAdvance }), step)
			return Effect.sync(() => handler(enabled))
		}).pipe(Effect.as(Component.noop)),
)

// Reports `Applied` once, when it is mounted: `useMountEffect(onApply)`. Draws nothing.
const WorkspaceSetupAutoOpenApplierEvents = UiSchema.TaggedEnum({ Applied: {} })
const WorkspaceSetupAutoOpenApplier = Html.component({
	name: 'WorkspaceSetupAutoOpenApplier',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	events: WorkspaceSetupAutoOpenApplierEvents,
}).make({
	init: ($) => $.set({}).emit(WorkspaceSetupAutoOpenApplierEvents.Applied()),
	update: {},
	view: (h) => h.text(''),
})

const githubScopeOf = (props: Props) => ({ taskId: props.taskId })

const derivedOf = (props: Props, model: typeof TaskSidebarPanelModel.Type) => {
	const { task, data } = props
	const isProjectWorkspace = task.workspace_id !== null
	const workspaceHosts = isProjectWorkspace
		? []
		: deriveWorkspaceHostGroups({
				hosts: data.workspaceSetup.hosts,
				workspaceSpec: task.workspace_spec,
				workspaceState: task.workspace_state,
				currentUserHostId: data.userHostId,
			})
	const githubScope = githubScopeOf(props)
	const githubScopeKey = pullRequestScopeKey(githubScope)
	const githubTab = model.hasGithubTab
		? { failingCheckCount: model.githubFailingCheckCount, attention: model.githubAttention }
		: null
	const workspaceRevision = workspaceHosts
		.map((host) => `${host.hostId}@${host.setupRow?.updated_at ?? ''}`)
		.join('|')
	const workflow = taskWorkflowInfo(task)
	const userSettings = model.userSettingsRead.data?.[0]
	const { settings } = taskSettingsOf(task, model.userId ?? undefined, userSettings)
	// Map session table rows to WorkflowSession format for the graph
	const workflowSessions = data.sessions.flatMap((s): WorkflowSession[] => {
		const status = s.status
		if (status === undefined) {
			return []
		}
		return [
			{
				id: s.id,
				title: s.title ?? undefined,
				status,
				labelName: s.labels?.[0]?.name ?? 'rpi:todo',
				labelTitle: s.labels?.[0]?.title ?? 'todo',
				artifacts: [],
			},
		]
	})
	const visibility: Visible = {
		graph: workflow.workflowPhases.length > 0,
		artifacts: props.sidebarArtifacts.length > 0,
		github: model.hasGithubTab,
		changes: model.diffViewerEnabled && props.taskDiffReview.files.rows.length > 0,
		diffs: model.diffViewerEnabled && props.taskDiffReview.files.rows.length > 0,
		workspace: isProjectWorkspace || workspaceHosts.length > 0,
		'scratch-pad': model.scratchPadEnabled,
		'auto-advance': true,
	}
	const setupRow = data.workspaceSetup.activeRow
	return {
		isProjectWorkspace,
		workspaceHosts,
		githubScope,
		githubScopeKey,
		githubTab,
		workspaceRevision,
		workflow,
		userSettings,
		settings,
		workflowSessions,
		visibleSidebarTabs: getVisibleSidebarTabs(visibility),
		isArtifactOpen: Boolean(props.selectedArtifactId && props.sidebarTab === 'artifacts'),
		shouldOpenWorkspaceSetup: !!setupRow && (setupRow.status !== 'done' || !!setupRow.error),
	}
}

const TaskSidebarPanelModel = Schema.Struct({
	// The settings and stores the panel read.
	diffViewerEnabled: Schema.Boolean,
	scratchPadEnabled: Schema.Boolean,
	hasGithubTab: Schema.Boolean,
	githubFailingCheckCount: Schema.Number,
	githubAttention: Schema.NullOr(opaque<GitHubPanelAttention>()),
	userId: Schema.NullOr(Schema.String),
	userSettingsRead: opaque<UserSettingsRead>(),
	initialCommitDone: Schema.Boolean,
	workspaceSetupOpened: Schema.Boolean,
})

const cycleEventsOf = (step: ReturnType<typeof sidebarCycleStepOf>): Events[] => {
	const events: Events[] = []
	if (step.expand) {
		events.push(TaskSidebarPanelEvents.RequestedExpandSidebar())
	}
	if (step.tab !== null) {
		events.push(TaskSidebarPanelEvents.RequestedChangeSidebarTab({ tab: step.tab }))
	}
	if (step.collapse) {
		events.push(TaskSidebarPanelEvents.RequestedCollapseSidebar())
	}
	return events
}

/**
 * The right sidebar panel on the task detail page: a collapsible panel hosting the sidebar widget (workflow graph /
 * artifacts / auto-advance). Owns the task settings, workflow info and auto-advance toggle handlers, as the React panel did.
 *
 * The page draws it inside the group's panel, keyed on the task, and inside a `TaskDiffVisibilityStoreProvider` (the review
 * tabs read the task's visibility store from it):
 *   ResizablePanel(h, group, { id: 'sidebar' }).children(TaskSidebarPanel(h, { key: taskId, props, onEmit }))
 * with the panel's config `TASK_SIDEBAR_PANEL_CONFIG` in the group's `panels`. React's panel also drew the controller
 * registration and the workspace auto-open as siblings of the panel; they draw nothing and sit first in this root.
 */
export const TaskSidebarPanel = Html.component({
	name: 'TaskSidebarPanel',
	props: TaskSidebarPanelProps,
	model: TaskSidebarPanelModel,
	message: TaskSidebarPanelMessage,
	events: TaskSidebarPanelEvents,
	reads: { visibility: TaskDiffVisibilityStoreProvider },
	restore: false,
}).make({
	init: ($) => {
		const scopeKey = pullRequestScopeKey(githubScopeOf($.props))
		const panel = useGitHubPanelStore.getState()
		return $.set({
			diffViewerEnabled: useSettingsStore.getState().diffViewerEnabled,
			scratchPadEnabled: useSettingsStore.getState().scratchPadEnabled,
			hasGithubTab: false,
			githubFailingCheckCount: countGitHubPanelFailingChecks(panel.sections, scopeKey),
			githubAttention: panel.attention[scopeKey] ?? null,
			userId: readBridge(AuthBridge).user?.id ?? null,
			userSettingsRead: noLiveQueryRead(),
			initialCommitDone: false,
			workspaceSetupOpened: false,
		}).run(WaitForInitialCommit.make())
	},
	update: {
		ChangedDiffViewerEnabled: ($, { enabled }) => $.evolve({ diffViewerEnabled: enabled }),
		ChangedScratchPadEnabled: ($, { enabled }) => $.evolve({ scratchPadEnabled: enabled }),
		ChangedHasGitHubTab: ($, { hasGithubTab }) => $.evolve({ hasGithubTab }),
		ChangedGitHubFailingChecks: ($, { count }) => $.evolve({ githubFailingCheckCount: count }),
		ChangedGitHubAttention: ($, { attention }) => $.evolve({ githubAttention: attention }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedUserSettings: ($, { read }) => $.evolve({ userSettingsRead: read }),
		CompletedInitialCommit: ($) => $.evolve({ initialCommitDone: true }),
		PickedSidebarTab: ($, { tab }) =>
			$.run(
				ChangeSidebarTabEffects.make({
					tab,
					previousTab: $.props.sidebarTab,
					githubScopeKey: pullRequestScopeKey(githubScopeOf($.props)),
					review: $.props.taskDiffReview,
				}),
			).emit(TaskSidebarPanelEvents.RequestedChangeSidebarTab({ tab })),
		PickedArtifact: ($, { artifactId }) => $.emit(TaskSidebarPanelEvents.RequestedOpenArtifact({ artifactId })),
		PickedViewMode: ($, { mode }) => $.run(SetArtifactViewMode.make({ mode })),
		ClickedCloseArtifact: ($) => $.emit(TaskSidebarPanelEvents.RequestedCloseArtifactPanel()),
		ClickedToggleSidebar: ($) => $.emit(TaskSidebarPanelEvents.RequestedCollapseSidebar()),
		FinishedCommentScroll: ($) => $.emit(TaskSidebarPanelEvents.RequestedClearPendingScroll()),
		CopiedWorkspaceNode: ($, { node }) => $.run(CopyWorkspaceNode.make({ node })),
		ToggledAutoAdvance: ($, { step, enabled }) =>
			$.run(
				ToggleAutoAdvance.make({
					task: $.props.task,
					userId: $.model.userId,
					userSettings: $.model.userSettingsRead.data?.[0],
					step,
					enabled,
				}),
			),
		RequestedCycleSidebar: ($, { direction }) => {
			const derived = derivedOf($.props, $.model)
			const step = sidebarCycleStepOf({
				direction,
				visibleTabs: derived.visibleSidebarTabs,
				currentTab: $.props.sidebarTab,
				isCollapsed: $.props.isSidebarCollapsed(),
			})
			const events = cycleEventsOf(step)
			if (step.tab !== null) {
				const tabEffects = ChangeSidebarTabEffects.make({
					tab: step.tab,
					previousTab: $.props.sidebarTab,
					githubScopeKey: derived.githubScopeKey,
					review: $.props.taskDiffReview,
				})
				return step.focus === 'main'
					? $.run(tabEffects, FocusMainPane.make()).emit(...events)
					: $.run(tabEffects, FocusSidebarPane.make()).emit(...events)
			}
			if (step.focus === 'main') {
				return $.run(FocusMainPane.make()).emit(...events)
			}
			if (step.focus === 'sidebar') {
				return $.run(FocusSidebarPane.make()).emit(...events)
			}
			return $.emit(...events)
		},
		RequestedExpandPane: ($) => $.emit(TaskSidebarPanelEvents.RequestedExpandSidebar()),
		NeedsWorkspaceAttention: ($) =>
			$.evolve({ workspaceSetupOpened: true }).emit(TaskSidebarPanelEvents.RequestedFocusWorkspace()),
		// `handleOpenDiffPlacement`: the Changes tree already opened the file in the model, so only a sidebar placement
		// switches the tab, through the page's own handler.
		RequestedOpenDiffPlacement: ($, { placement }) =>
			placement === 'sidebar'
				? $.emit(TaskSidebarPanelEvents.RequestedChangeSidebarTab({ tab: 'diffs' }))
				: $.model,
		RequestedCloseDiffReview: ($) =>
			$.run(CloseDiffReviewSidebar.make({ review: $.props.taskDiffReview })).emit(
				TaskSidebarPanelEvents.RequestedChangeSidebarTab({ tab: 'changes' }),
			),
		RequestedOpenDiffFullscreen: ($) => $.run(OpenDiffReviewFullscreen.make({ review: $.props.taskDiffReview })),
	},
	subscriptions: ({ props, model }) => {
		const derived = derivedOf(props, model)
		return [
			Subscription.make(
				'diff-viewer-enabled',
				zustandStream(useSettingsStore, (state) => state.diffViewerEnabled).pipe(
					Stream.map((enabled) => TaskSidebarPanelMessage.ChangedDiffViewerEnabled({ enabled })),
				),
			),
			Subscription.make(
				'scratch-pad-enabled',
				zustandStream(useSettingsStore, (state) => state.scratchPadEnabled).pipe(
					Stream.map((enabled) => TaskSidebarPanelMessage.ChangedScratchPadEnabled({ enabled })),
				),
			),
			Subscription.make(
				'github-status',
				gitHubStatusStream().pipe(
					Stream.map((github) =>
						TaskSidebarPanelMessage.ChangedHasGitHubTab({ hasGithubTab: github !== null }),
					),
				),
			),
			Subscription.make('github-failing-checks', [derived.githubScopeKey], ([scopeKey]) =>
				gitHubPanelFailingChecksStream(scopeKey).pipe(
					Stream.map((count) => TaskSidebarPanelMessage.ChangedGitHubFailingChecks({ count })),
				),
			),
			Subscription.make('github-attention', [derived.githubScopeKey], ([scopeKey]) =>
				gitHubPanelAttentionStream(scopeKey).pipe(
					Stream.map((attention) => TaskSidebarPanelMessage.ChangedGitHubAttention({ attention })),
				),
			),
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => TaskSidebarPanelMessage.ChangedUserId({ userId })),
				),
			),
			Subscription.make('task-user-settings', [props.taskId, model.userId], ([taskId, userId]) =>
				taskUserSettingsStream(taskId, userId ?? undefined).pipe(
					Stream.map((read) => TaskSidebarPanelMessage.ChangedUserSettings({ read })),
				),
			),
			// Same boundary as SessionSidebarPanel: artifact-panel hotkeys only fire while the artifact viewer is open here.
			model.initialCommitDone &&
				derived.isArtifactOpen &&
				Subscription.make(
					'artifact-panel-scope',
					hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARTIFACT_PANEL, componentName: 'TaskArtifactViewer' }),
				),
			props.editingSessionId === null &&
				Subscription.make(
					'sidebar-cycle-hotkeys',
					sidebarCycleHotkeyStream(CYCLE_SCOPES).pipe(
						Stream.map((direction) => TaskSidebarPanelMessage.RequestedCycleSidebar({ direction })),
					),
				),
		]
	},
	view: (h, model) => {
		const { props } = h
		const { taskId, task, data, taskDiffReview } = props
		const derived = derivedOf(props, model)
		const { isProjectWorkspace, workflow, settings, githubScope, githubTab, workspaceRevision } = derived
		const { visibleAutoAdvanceToggles } = workflow
		const workspaceAutoOpen = (() => {
			if (
				props.suppressWorkspaceSetupAutoOpen === true ||
				model.workspaceSetupOpened ||
				props.hasUserChosenSidebarTab
			) {
				return null
			}
			if (isProjectWorkspace) {
				return ProjectWorkspaceAttentionMonitor(h, {
					props: { taskId },
					onEmit: { NeedsAttention: () => TaskSidebarPanelMessage.NeedsWorkspaceAttention() },
				})
			}
			return derived.shouldOpenWorkspaceSetup
				? WorkspaceSetupAutoOpenApplier(h, {
						props: {},
						onEmit: { Applied: () => TaskSidebarPanelMessage.NeedsWorkspaceAttention() },
					})
				: null
		})()
		const visibilityStore: TaskDiffVisibilityStore = h.reads.visibility
		return h.div.class('flex h-full min-h-0 flex-col').children(
			RightPaneControllerRegistration(h, {
				key: props.rightSidebarMode,
				props: {},
				onEmit: { RequestedExpand: () => TaskSidebarPanelMessage.RequestedExpandPane() },
			}),
			workspaceAutoOpen,
			SidebarWidgetHeaderStrip(h, {
				slots: {
					content: RightSidebarToggleButton(h, {
						props: { sidebarCollapsed: false },
						onEmit: { RequestedToggleSidebar: () => TaskSidebarPanelMessage.ClickedToggleSidebar() },
					}),
				},
			}),
			h.div.class('min-h-0 flex-1').children(
				SidebarWidget(h, {
					props: {
						activeTab: props.sidebarTab,
						events: [],
						focusedEventId: null,
						todos: [],
						artifacts: props.sidebarArtifacts,
						deletedArtifacts: props.deletedArtifacts,
						workflowSessions: derived.workflowSessions,
						workflowPhases: workflow.workflowPhases,
						workspaceState: task.workspace_state ?? null,
						workspaceHosts: derived.workspaceHosts,
						hasWorkspaceContent: isProjectWorkspace,
						taskId,
						scratchPadStorageKey: `riptide-scratch-pad.task.${taskId}`,
						scratchPadEnabled: model.scratchPadEnabled,
						hasChangedFiles: taskDiffReview.files.rows.length > 0,
						workingDirectory: data.resolvedWorkingDirectory ?? undefined,
						currentUserId: data.userId,
						canDeleteArtifacts: data.canEditTask,
						pendingScrollCommentId: props.pendingScrollCommentId,
						segmentByReadWriteEdit: false,
						questionsToResearchEnabled: settings.autoAdvanceQuestionsToResearch,
						questionsToResearchToggleable: true,
						researchToDesignEnabled: settings.autoAdvanceResearchToDesign,
						researchToDesignToggleable: true,
						planToWorktreeEnabled: settings.autoAdvancePlanToWorktree,
						planToWorktreeToggleable: visibleAutoAdvanceToggles.has('auto_advance_plan_to_worktree'),
						planAutoAdvanceLabel: workflow.planAutoAdvanceLabel,
						planAutoAdvanceTitle: workflow.planAutoAdvanceTitle,
						worktreeToImplementationEnabled: settings.autoAdvanceWorktreeToImplementation,
						worktreeToImplementationToggleable: visibleAutoAdvanceToggles.has(
							'auto_advance_worktree_to_implementation',
						),
						implementationToPrEnabled: settings.autoAdvanceImplementationToPr,
						implementationToPrToggleable: visibleAutoAdvanceToggles.has(
							'auto_advance_implementation_to_pr',
						),
						isAutoAdvanceDisabled: !data.canEditTask,
						githubTab,
						hasChildren: true,
					},
					onEmit: { RequestedTab: ({ tab }) => TaskSidebarPanelMessage.PickedSidebarTab({ tab }) },
					view: (sidebar) =>
						SidebarWidgetView(h, sidebar, {
							onArtifactClick: (artifactId) => TaskSidebarPanelMessage.PickedArtifact({ artifactId }),
							onArtifactSelect: (artifactId) => TaskSidebarPanelMessage.PickedArtifact({ artifactId }),
							onArtifactClose: TaskSidebarPanelMessage.ClickedCloseArtifact(),
							onArtifactViewMode: (mode) => TaskSidebarPanelMessage.PickedViewMode({ mode }),
							onDeletedArtifactClick: (artifactId) =>
								TaskSidebarPanelMessage.PickedArtifact({ artifactId }),
							onArtifactScrollComplete: TaskSidebarPanelMessage.FinishedCommentScroll(),
							onCopyWorkspaceNode: (node) => TaskSidebarPanelMessage.CopiedWorkspaceNode({ node }),
							onScratchPadCycleForward: TaskSidebarPanelMessage.RequestedCycleSidebar({
								direction: 'forward',
							}),
							onScratchPadCycleBackward: TaskSidebarPanelMessage.RequestedCycleSidebar({
								direction: 'backward',
							}),
							// The workflow graph is a React surface, which calls this directly.
							onWorkflowSessionClick: (sessionId) => {
								void readRouter().navigate({ to: '/sessions/$sessionId', params: { sessionId } })
							},
							onAutoAdvanceToggle: (step, enabled) =>
								TaskSidebarPanelMessage.ToggledAutoAdvance({ step, enabled }),
							workspaceContent: isProjectWorkspace
								? WiredProjectWorkspaceTab(h, { props: { taskId } })
								: undefined,
							workspaceSetupContent: (hostId, localPath) =>
								hostId === data.workspaceSetup.activeHostId
									? WiredWorkspaceSetupStatus(h, {
											key: `setup:${hostId}:${localPath}`,
											props: {
												taskId,
												taskName: task.name,
												setup: data.workspaceSetup,
												workspaceSpec: task.workspace_spec,
												hasSession: data.sessions.length > 0,
												localPath,
											},
										})
									: undefined,
							workspaceHostAction: (hostId) =>
								hostId === data.workspaceSetup.activeHostId
									? WiredWorkspaceSetupStatus(h, {
											key: `action:${hostId}`,
											props: {
												taskId,
												taskName: task.name,
												setup: data.workspaceSetup,
												workspaceSpec: task.workspace_spec,
												renderEditTrigger: true,
											},
										})
									: undefined,
							children: (tabs) => [
								githubTab !== null &&
									WiredGitHubTab(h, tabs, { props: { scope: githubScope, workspaceRevision } }),
								TabsContent(h, tabs, {
									value: 'changes',
									class: 'mt-0 min-h-0 flex-1 overflow-hidden data-[state=active]:flex data-[state=active]:flex-col',
								})?.children(
									props.sidebarTab === 'changes' &&
										TaskDiffChangesContent(h, {
											props: { model: taskDiffReview, allowPrimary: true, visibilityStore },
											onEmit: {
												RequestedOpenPlacement: ({ placement }) =>
													TaskSidebarPanelMessage.RequestedOpenDiffPlacement({ placement }),
											},
										}),
								),
								TabsContent(h, tabs, {
									value: 'diffs',
									class: 'mt-0 min-h-0 flex-1 overflow-hidden data-[state=active]:flex data-[state=active]:flex-col',
								})?.children(
									props.sidebarTab === 'diffs' &&
										taskDiffReview.activePlacement === 'sidebar' &&
										TaskDiffReviewWorkspace(h, {
											props: { model: taskDiffReview, visibilityStore },
											onEmit: {
												RequestedClose: () =>
													TaskSidebarPanelMessage.RequestedCloseDiffReview(),
												RequestedToggleFullscreen: () =>
													TaskSidebarPanelMessage.RequestedOpenDiffFullscreen(),
											},
										}),
								),
							],
						}),
				}),
			),
		)
	},
})
