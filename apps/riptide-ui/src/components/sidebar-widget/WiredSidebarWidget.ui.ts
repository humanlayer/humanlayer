import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GetGitHubStatusOutput } from '@humanlayer/riptide-api-contract/api/integrations/github/get-status'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { hasPhaseTip } from '@humanlayer/ui/components/phase-tip-banner.ui'
import { getVisibleMinimapEvents, type MinimapEvent } from '@humanlayer/ui/components/vertical-minimap.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { SessionDiffSidebarTabs } from '@/components/diffs/SessionDiffSidebarTabs.ui'
import { pullRequestScopeKey } from '@/components/github/pull-request-branch'
import { WiredGitHubTab } from '@/components/github/WiredGitHubTab.ui'
import { focusRightPaneSurface } from '@/components/keyboard-focus-transfer'
import { WiredProjectWorkspaceTab } from '@/components/project-workspace/WiredProjectWorkspaceTab.ui'
import { deriveSessionArtifactHost } from '@/components/session-detail/session-artifact-host'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { WiredWorkspaceSetupStatus } from '@/components/task-detail/WiredWorkspaceSetupStatus.ui'
import { readStoredJson, stringsOf, writeStoredJson } from '@/components/WiredPhaseTipModal.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { deletedTaskArtifactsQuery } from '@/hooks/live-queries/useTaskArtifacts.ui'
import type { TaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import {
	noTaskWorkspaceSetupSource,
	taskWorkspaceSetupSourceStream,
	type TaskWorkspaceSetupSource,
	taskWorkspaceSetupViewOf,
} from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { GitHubPanelAttention } from '@/hooks/stores/githubPanelStore.ui'
import { useGitHubPanelStore } from '@/hooks/stores/githubPanelStore.ui'
import { gitHubPanelAttentionStream, gitHubPanelFailingChecksStream } from '@/hooks/stores/githubPanelStore.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { DiffReviewPlacement } from '@/hooks/stores/taskDiffReviewStore'
import { TaskDiffVisibilityStoreSchema } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'
import { DISMISSED_TIP_TYPES_KEY } from '@/lib/preferences'
import { deriveWorkspaceHostGroups, type WorkspaceHostGroup } from '@/lib/workspace-host-groups'
import { getLatestInvokedRpiPhase } from '@/utils/phase-tips'
import { eventsToMinimapEvents, extractTodosFromEvents } from '@/utils/sidebar-transforms'

import { ForkSelectorPanel } from './ForkSelectorPanel.ui'
import type { SidebarGitHubTab } from './sidebar-tab-state'
import { getVisibleSidebarTabs, type SidebarTab } from './sidebar-tabs'
import { SidebarWidget, SidebarWidgetView, setSidebarArtifactViewMode } from './SidebarWidget.ui'
import { copyWorkspaceDirectory } from './SidebarWidgetWorkspace.ui'

// Cycling the sidebar with s/shift+s moves keyboard focus to match: a cycle that keeps the sidebar open focuses it; one
// that collapses it returns to MAIN.
const focusSidebarPane = () => {
	useFocusStore.getState().focusRightPane()
	requestAnimationFrame(() => focusRightPaneSurface())
}
const focusMainPane = () => useFocusStore.getState().focusMain()

type Detail = SessionDetailContextValue
type Review = TaskDiffReviewModel | null

const EMPTY_FLAGS: readonly never[] = []
const CYCLE_SCOPES = [
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.ARTIFACT_PANEL,
	HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
]
const MINIMAP_HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.SESSION_DETAIL],
	area: 'RIGHT_PANE' as const,
	preventDefault: true,
}

/* ------------------------------------------------------------------------------------------------ */
/* What the hooks kept in memos                                                                      */
/* ------------------------------------------------------------------------------------------------ */

interface Memo<A> {
	current: { readonly deps: readonly unknown[]; readonly value: A } | null
}

const newMemo = <A>(): Memo<A> => ({ current: null })

// `useMemo`: the value of the last call while every dependency is the same one.
const memoOf = <A>(slot: Memo<A>, deps: readonly unknown[], compute: () => A): A => {
	const cached = slot.current
	if (
		cached !== null &&
		cached.deps.length === deps.length &&
		cached.deps.every((dep, index) => Object.is(dep, deps[index]))
	) {
		return cached.value
	}
	const value = compute()
	slot.current = { deps, value }
	return value
}

interface Internals {
	readonly setup: Memo<TaskWorkspaceSetupView>
	readonly workspaceHosts: Memo<WorkspaceHostGroup[]>
	readonly phase: Memo<string | null>
	readonly minimapEvents: Memo<MinimapEvent[]>
	readonly visibleMinimapEvents: Memo<MinimapEvent[]>
	readonly todos: Memo<ReturnType<typeof extractTodosFromEvents>>
	readonly githubScope: Memo<PullRequestScope>
	readonly githubTab: Memo<SidebarGitHubTab | null>
}

const createInternals = (): Internals => ({
	setup: newMemo(),
	workspaceHosts: newMemo(),
	phase: newMemo(),
	minimapEvents: newMemo(),
	visibleMinimapEvents: newMemo(),
	todos: newMemo(),
	githubScope: newMemo(),
	githubTab: newMemo(),
})

/* ------------------------------------------------------------------------------------------------ */
/* Reads                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

const taskRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId ? q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)) : undefined,
	)
type TaskRows = Stream.Success<ReturnType<typeof taskRowsStream>>

const deletedRowsStream = (taskId: string | null) =>
	syncLiveQueryStream((q, sync) => deletedTaskArtifactsQuery(q, sync, taskId ?? undefined))
type DeletedRows = Stream.Success<ReturnType<typeof deletedRowsStream>>

/* ------------------------------------------------------------------------------------------------ */
/* Component                                                                                        */
/* ------------------------------------------------------------------------------------------------ */

// What `useSessionDetail()`, `useOptionalSessionDiff()` and the task's `useTaskDiffVisibilityStoreApi()` gave the React
// component come in as props: those are React contexts with no bridge key, so the host reads them. Every callback of the
// session detail runs in `RunAction`.
export const WiredSidebarWidgetProps = Schema.Struct({
	pendingFullscreenArtifactId: Schema.optional(Schema.String),
	detail: opaque<Detail>(),
	// `null` while the session has no task (no `TaskDiffScope` above it).
	taskDiffReview: Schema.NullOr(opaque<TaskDiffReviewModel>()),
	visibilityStore: Schema.NullOr(TaskDiffVisibilityStoreSchema),
})
type Props = typeof WiredSidebarWidgetProps.Type

const Model = Schema.Struct({
	hasAutoExpandedArtifacts: Schema.Boolean,
	taskRows: Schema.NullOr(opaque<TaskRows>()),
	deletedRows: Schema.NullOr(opaque<DeletedRows>()),
	setupSource: opaque<TaskWorkspaceSetupSource>(),
	github: Schema.NullOr(opaque<GetGitHubStatusOutput>()),
	githubFailingChecks: Schema.Number,
	githubAttention: Schema.NullOr(opaque<GitHubPanelAttention>()),
	focusedEventId: Schema.NullOr(Schema.String),
	selectedArtifactId: Schema.NullOr(Schema.String),
	diffViewerEnabled: Schema.Boolean,
	scratchPadEnabled: Schema.Boolean,
	userId: Schema.NullOr(Schema.String),
	internals: opaque<Internals>(),
})
type Model = typeof Model.Type

const Message = UiSchema.TaggedEnum({
	ChangedTaskRows: { read: opaque<TaskRows>() },
	ChangedDeletedRows: { read: opaque<DeletedRows>() },
	ChangedSetupSource: { source: opaque<TaskWorkspaceSetupSource>() },
	ChangedGitHubStatus: { github: Schema.NullOr(opaque<GetGitHubStatusOutput>()) },
	ChangedGitHubFailingChecks: { count: Schema.Number },
	ChangedGitHubAttention: { attention: Schema.NullOr(opaque<GitHubPanelAttention>()) },
	ChangedFocusedEventId: { eventId: Schema.NullOr(Schema.String) },
	ChangedSelectedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedDiffViewerEnabled: { enabled: Schema.Boolean },
	ChangedScratchPadEnabled: { enabled: Schema.Boolean },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	AppliedAutoExpand: {},
	NeededMinimapTab: {},
	PressedCycleForward: {},
	PressedCycleBackward: {},
	PressedNextMinimapEvent: {},
	PressedPreviousMinimapEvent: {},
	RequestedTab: { tab: opaque<SidebarTab>() },
	RequestedMinimapEvent: { eventId: Schema.String },
	RequestedArtifact: { artifactId: Schema.String },
	RequestedCloseArtifact: {},
	RequestedArtifactViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedEnterPresentation: {},
	RequestedExitPresentation: {},
	RegisteredPresentationHandle: { handle: opaque<unknown>() },
	FinishedCommentScroll: {},
	RequestedTipDontShowAgain: {},
	RequestedOpenPlacement: { placement: opaque<DiffReviewPlacement>() },
	RequestedReviewClose: {},
	RequestedCopyWorkspaceNode: { node: opaque<Parameters<typeof copyWorkspaceDirectory>[0]>() },
	RequestedForkSelectEvent: { eventId: Schema.String },
	RequestedForkCancel: {},
	RequestedForkConfirm: {},
})
type Msg = typeof Message.Type
type Context = Component.Update<Model, Msg, never, Props>

// A callback of the session detail (`handleArtifactClick`, `fork.handleForkCancel`...): React state setters and refs the
// provider owns, so they run in a Command.
const RunAction = Command.make('app/sidebar-widget/RunAction', { args: { run: opaque<() => void>() } }, ({ run }) =>
	Effect.sync(() => {
		run()
		return Component.noop
	}),
)

const SetArtifactViewMode = Command.make(
	'app/sidebar-widget/SetArtifactViewMode',
	{ args: { mode: opaque<ArtifactViewMode>() } },
	({ mode }) => setSidebarArtifactViewMode(mode).pipe(Effect.as(Component.noop)),
)

const CopyWorkspaceNode = Command.make(
	'app/sidebar-widget/CopyWorkspaceNode',
	{ args: { node: opaque<Parameters<typeof copyWorkspaceDirectory>[0]>() } },
	({ node }) => copyWorkspaceDirectory(node).pipe(Effect.as(Component.noop)),
)

const run = ($: Context, action: () => void) => $.run(RunAction.make({ run: action }))

/* ------------------------------------------------------------------------------------------------ */
/* Derived state: what the React component computed on each render                                  */
/* ------------------------------------------------------------------------------------------------ */

const deriveOf = (props: Props, model: Model) => {
	const { internals } = model
	const { detail, taskDiffReview } = props
	const { session, conversation, artifactPanel, isModalOpen } = detail
	const artifactHost = deriveSessionArtifactHost({
		...detail,
		pendingFullscreenArtifactId: props.pendingFullscreenArtifactId,
	})
	const taskId = session.task_id
	const task = model.taskRows?.data?.[0]
	const isProjectWorkspace = task?.workspace_id != null
	const setupBlocksFirstSession = task?.workspace_spec?.setupBlocksFirstSession ?? false
	const workspaceSetup = memoOf(internals.setup, [model.setupSource, session.host_id, setupBlocksFirstSession], () =>
		taskWorkspaceSetupViewOf(model.setupSource, session.host_id, setupBlocksFirstSession),
	)
	const workspaceHosts = memoOf(
		internals.workspaceHosts,
		[
			isProjectWorkspace,
			session.created_by,
			session.host_id,
			task?.workspace_spec,
			task?.workspace_state,
			model.userId,
			workspaceSetup.hosts,
		],
		() =>
			isProjectWorkspace
				? []
				: deriveWorkspaceHostGroups({
						hosts: workspaceSetup.hosts,
						workspaceSpec: task?.workspace_spec,
						workspaceState: task?.workspace_state,
						currentUserHostId:
							model.userId !== null && session.created_by === model.userId ? session.host_id : null,
					}),
	)
	const currentPhase = memoOf(internals.phase, [conversation.events], () =>
		getLatestInvokedRpiPhase(conversation.events),
	)
	// Tips tab is visible only for invoked phases that have written tip content.
	const activeTipPhase = hasPhaseTip(currentPhase) ? currentPhase : null
	const minimapEvents = memoOf(internals.minimapEvents, [conversation.events], () =>
		eventsToMinimapEvents(conversation.events),
	)
	const visibleMinimapEvents = memoOf(internals.visibleMinimapEvents, [minimapEvents], () =>
		getVisibleMinimapEvents(minimapEvents),
	)
	const todos = memoOf(internals.todos, [conversation.events], () =>
		extractTodosFromEvents(conversation.events.filter((event) => !event.parentToolUseId)),
	)
	const hasGithubTab = model.github !== null
	const githubScope = memoOf(internals.githubScope, [session.id], () => ({ sessionId: session.id }))
	const githubScopeKey = pullRequestScopeKey(githubScope)
	const githubTab = memoOf(
		internals.githubTab,
		[hasGithubTab, model.githubFailingChecks, model.githubAttention],
		() =>
			hasGithubTab ? { failingCheckCount: model.githubFailingChecks, attention: model.githubAttention } : null,
	)
	const hasDiffReview = model.diffViewerEnabled && Boolean(taskId) && Boolean(taskDiffReview?.files.rows.length)
	const hasTodos = todos.length > 0
	const hasArtifacts = artifactPanel.sessionArtifacts.length > 0
	const hasTips = activeTipPhase !== null
	const hasWorkspace = isProjectWorkspace || workspaceHosts.length > 0
	const visibleTabs = getVisibleSidebarTabs({
		github: githubTab !== null,
		artifacts: hasArtifacts,
		changes: hasDiffReview,
		diffs: hasDiffReview,
		minimap: true,
		'scratch-pad': model.scratchPadEnabled,
		workspace: hasWorkspace,
		tips: hasTips,
		todos: hasTodos,
	})
	const workspaceRevision = workspaceHosts
		.map((host) => `${host.hostId}@${host.setupRow?.updated_at ?? ''}`)
		.join('|')
	return {
		artifactHost,
		taskId,
		task,
		isProjectWorkspace,
		workspaceSetup,
		workspaceHosts,
		currentPhase,
		activeTipPhase,
		minimapEvents,
		visibleMinimapEvents,
		todos,
		githubScope,
		githubScopeKey,
		githubTab,
		hasDiffReview,
		hasArtifacts,
		visibleTabs,
		workspaceRevision,
		activeTab: artifactPanel.sidebarTab,
		isModalOpen,
	}
}
type Derived = ReturnType<typeof deriveOf>

/* ------------------------------------------------------------------------------------------------ */
/* What `useSessionDiffSidebar` and `useSessionMinimap` did                                          */
/* ------------------------------------------------------------------------------------------------ */

interface TabContext {
	readonly detail: Detail
	readonly taskDiffReview: Review
	readonly activeTab: SidebarTab
	readonly githubScopeKey: string
	readonly visibleTabs: SidebarTab[]
}

const tabContextOf = (props: Props, derived: Derived): TabContext => ({
	detail: props.detail,
	taskDiffReview: props.taskDiffReview,
	activeTab: derived.activeTab,
	githubScopeKey: derived.githubScopeKey,
	visibleTabs: derived.visibleTabs,
})

// Opening the GitHub tab, or leaving it, is what clears its attention dot.
const changeTab = (context: TabContext, nextTab: SidebarTab) => {
	if (nextTab === 'github' || context.activeTab === 'github') {
		useGitHubPanelStore.getState().clearAttention(context.githubScopeKey)
	}
	context.detail.artifactPanel.handleSidebarTabChange(nextTab)
	if (nextTab === 'diffs') {
		context.taskDiffReview?.openSidebar()
	} else {
		context.taskDiffReview?.closeSidebar()
	}
}

// s: first tab -> ... -> last tab -> collapsed -> first tab.
const cycleForward = (context: TabContext) => {
	const { artifactPanel } = context.detail
	const { visibleTabs } = context
	const firstTab = visibleTabs[0]
	if (artifactPanel.sidebarPanelRef.current?.isCollapsed() ?? false) {
		artifactPanel.expandSidebar()
		if (firstTab) {
			changeTab(context, firstTab)
		}
		focusSidebarPane()
		return
	}
	const currentIndex = visibleTabs.indexOf(context.activeTab)
	const isLastTab = currentIndex >= visibleTabs.length - 1 || currentIndex === -1
	if (isLastTab) {
		artifactPanel.collapseSidebar()
		focusMainPane()
		return
	}
	const nextTab = visibleTabs[currentIndex + 1]
	if (nextTab === undefined) {
		return
	}
	changeTab(context, nextTab)
	focusSidebarPane()
}

// shift+s: collapsed -> last tab -> ... -> first tab -> collapsed.
const cycleBackward = (context: TabContext) => {
	const { artifactPanel } = context.detail
	const { visibleTabs } = context
	const lastTab = visibleTabs[visibleTabs.length - 1]
	if (artifactPanel.sidebarPanelRef.current?.isCollapsed() ?? false) {
		artifactPanel.expandSidebar()
		if (lastTab) {
			changeTab(context, lastTab)
		}
		focusSidebarPane()
		return
	}
	const currentIndex = visibleTabs.indexOf(context.activeTab)
	const isFirstTab = currentIndex <= 0
	if (isFirstTab) {
		artifactPanel.collapseSidebar()
		focusMainPane()
		return
	}
	const previousTab = visibleTabs[currentIndex - 1]
	if (previousTab === undefined) {
		return
	}
	changeTab(context, previousTab)
	focusSidebarPane()
}

const focusEvent = (detail: Detail, eventId: string, source: 'keyboard' | 'mouse') => {
	detail.setFocusedEventId(eventId, source)
	const index =
		detail.visibleEventIndexRef.current.get(eventId) ??
		detail.conversation.rootEvents.findIndex((event) => event.id === eventId)
	if (index >= 0) {
		detail.virtualizerRef.current?.scrollToIndex(index, { align: 'center' })
	}
}

const moveFocus = ($: Context, direction: 1 | -1) => {
	const { visibleMinimapEvents } = deriveOf($.props, $.model)
	if (visibleMinimapEvents.length === 0) {
		return $.model
	}
	const currentIndex = visibleMinimapEvents.findIndex((event) => event.id === $.model.focusedEventId)
	const fallbackIndex = direction === 1 ? 0 : visibleMinimapEvents.length - 1
	const nextIndex =
		currentIndex === -1
			? fallbackIndex
			: Math.max(0, Math.min(currentIndex + direction, visibleMinimapEvents.length - 1))
	const eventId = visibleMinimapEvents[nextIndex]?.id
	if (!eventId) {
		return $.model
	}
	const { detail } = $.props
	return run($, () => focusEvent(detail, eventId, 'keyboard'))
}

/* ------------------------------------------------------------------------------------------------ */
/* The component                                                                                    */
/* ------------------------------------------------------------------------------------------------ */

// The sidebar widget for the desktop session detail page: minimap, artifacts, tips, and todos tabs, plus the fork
// selector when fork mode is active. Pulls session state from the session detail and owns the minimap click handler (focus +
// scroll-to-event) and the tab-cycle hotkeys. Draw it as
// `WiredSidebarWidget(h, { props: { pendingFullscreenArtifactId?, detail, taskDiffReview, visibilityStore } })`:
// `detail` is `useSessionDetail()`, `taskDiffReview` is `useOptionalSessionDiff()` and `visibilityStore` is the task's
// `useTaskDiffVisibilityStoreApi()` (null with no review).
export const WiredSidebarWidget = Html.component({
	name: 'WiredSidebarWidget',
	props: WiredSidebarWidgetProps,
	model: Model,
	message: Message,
}).make({
	init: () => ({
		hasAutoExpandedArtifacts: false,
		taskRows: null,
		deletedRows: null,
		setupSource: noTaskWorkspaceSetupSource,
		github: null,
		githubFailingChecks: 0,
		githubAttention: null,
		focusedEventId: null,
		selectedArtifactId: useArtifactViewerStore.getState().selectedArtifactId,
		diffViewerEnabled: useSettingsStore.getState().diffViewerEnabled,
		scratchPadEnabled: useSettingsStore.getState().scratchPadEnabled,
		userId: null,
		internals: createInternals(),
	}),
	update: {
		ChangedTaskRows: ($, { read }) => $.evolve({ taskRows: read }),
		ChangedDeletedRows: ($, { read }) => $.evolve({ deletedRows: read }),
		ChangedSetupSource: ($, { source }) => $.evolve({ setupSource: source }),
		ChangedGitHubStatus: ($, { github }) => $.evolve({ github }),
		ChangedGitHubFailingChecks: ($, { count }) => $.evolve({ githubFailingChecks: count }),
		ChangedGitHubAttention: ($, { attention }) => $.evolve({ githubAttention: attention }),
		ChangedFocusedEventId: ($, { eventId }) => $.evolve({ focusedEventId: eventId }),
		ChangedSelectedArtifactId: ($, { artifactId }) => $.evolve({ selectedArtifactId: artifactId }),
		ChangedDiffViewerEnabled: ($, { enabled }) => $.evolve({ diffViewerEnabled: enabled }),
		ChangedScratchPadEnabled: ($, { enabled }) => $.evolve({ scratchPadEnabled: enabled }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		// `AutoExpandArtifactsApplier`'s mount effect: once, while the sidebar has no stored state and artifacts exist.
		AppliedAutoExpand: ($) => {
			const { artifactPanel } = $.props.detail
			return $.evolve({ hasAutoExpandedArtifacts: true }).run(
				RunAction.make({
					run: () => {
						artifactPanel.expandSidebar()
						artifactPanel.handleSidebarTabChange('artifacts')
					},
				}),
			)
		},
		// The effect that leaves the Changes and Diffs tabs when there is nothing to review.
		NeededMinimapTab: ($) => {
			const { detail, taskDiffReview } = $.props
			return run($, () => {
				taskDiffReview?.closeSidebar()
				detail.artifactPanel.handleSidebarTabChange('minimap')
			})
		},
		PressedCycleForward: ($) => {
			const context = tabContextOf($.props, deriveOf($.props, $.model))
			return run($, () => cycleForward(context))
		},
		PressedCycleBackward: ($) => {
			const context = tabContextOf($.props, deriveOf($.props, $.model))
			return run($, () => cycleBackward(context))
		},
		PressedNextMinimapEvent: ($) => moveFocus($, 1),
		PressedPreviousMinimapEvent: ($) => moveFocus($, -1),
		RequestedTab: ($, { tab }) => {
			const context = tabContextOf($.props, deriveOf($.props, $.model))
			return run($, () => changeTab(context, tab))
		},
		RequestedMinimapEvent: ($, { eventId }) => {
			const { detail } = $.props
			return run($, () => focusEvent(detail, eventId, 'mouse'))
		},
		RequestedArtifact: ($, { artifactId }) => {
			const { artifactPanel } = $.props.detail
			return run($, () => artifactPanel.handleArtifactClick(artifactId))
		},
		RequestedCloseArtifact: ($) => {
			const { artifactPanel } = $.props.detail
			return run($, () => artifactPanel.handleArtifactPanelClose())
		},
		RequestedArtifactViewMode: ($, { mode }) => $.run(SetArtifactViewMode.make({ mode })),
		RequestedEnterPresentation: ($) => {
			const presentation = deriveOf($.props, $.model).artifactHost.presentation
			return run($, () => presentation?.onEnter())
		},
		RequestedExitPresentation: ($) => {
			const presentation = deriveOf($.props, $.model).artifactHost.presentation
			return run($, () => presentation?.onExit())
		},
		RegisteredPresentationHandle: ($, { handle }) => {
			const presentation = deriveOf($.props, $.model).artifactHost.presentation
			return run($, () => {
				if (presentation) {
					// SAFETY: the viewer emits the `ArtifactPresentationHandle` it created for this ref.
					presentation.handleRef.current = handle as (typeof presentation.handleRef)['current']
				}
			})
		},
		FinishedCommentScroll: ($) => {
			const { artifactPanel } = $.props.detail
			return run($, () => artifactPanel.setPendingScrollCommentId(null))
		},
		// Don't show again: dismiss the phase's tip, then move away from the tips tab as immediate feedback.
		RequestedTipDontShowAgain: ($) => {
			const { currentPhase } = deriveOf($.props, $.model)
			const { artifactPanel } = $.props.detail
			if (!currentPhase) {
				return $.model
			}
			return run($, () => {
				writeStoredJson(DISMISSED_TIP_TYPES_KEY, [
					...stringsOf(readStoredJson(DISMISSED_TIP_TYPES_KEY)),
					currentPhase,
				])
				artifactPanel.handleSidebarTabChange('minimap')
			})
		},
		RequestedOpenPlacement: ($, { placement }) => {
			const { artifactPanel } = $.props.detail
			return run($, () => artifactPanel.handleSidebarTabChange(placement === 'sidebar' ? 'diffs' : 'changes'))
		},
		RequestedReviewClose: ($) => {
			const { detail, taskDiffReview } = $.props
			return run($, () => {
				taskDiffReview?.closeSidebar()
				detail.artifactPanel.handleSidebarTabChange('changes')
			})
		},
		RequestedCopyWorkspaceNode: ($, { node }) => $.run(CopyWorkspaceNode.make({ node })),
		RequestedForkSelectEvent: ($, { eventId }) => {
			const { fork } = $.props.detail
			return run($, () => fork.handleForkSelectEvent(eventId))
		},
		RequestedForkCancel: ($) => {
			const { fork } = $.props.detail
			return run($, () => fork.handleForkCancel())
		},
		RequestedForkConfirm: ($) => {
			const { fork } = $.props.detail
			return run($, () => fork.handleForkSelectionConfirm())
		},
	},
	subscriptions: ({ props, model }) => {
		const derived = deriveOf(props, model)
		const { taskId, activeTab, githubScopeKey } = derived
		const cycleEnabled = !derived.isModalOpen && !model.selectedArtifactId
		const minimapKeysEnabled = activeTab === 'minimap' && !derived.isModalOpen
		const needsMinimapTab = !derived.hasDiffReview && (activeTab === 'changes' || activeTab === 'diffs')
		const needsAutoExpand =
			!props.detail.artifactPanel.hasStoredSidebarState && !model.hasAutoExpandedArtifacts && derived.hasArtifacts
		return [
			Subscription.make('task-rows', [taskId], ([id]) =>
				taskRowsStream(id).pipe(Stream.map((read) => Message.ChangedTaskRows({ read }))),
			),
			Subscription.make('deleted-artifacts', [taskId], ([id]) =>
				deletedRowsStream(id).pipe(Stream.map((read) => Message.ChangedDeletedRows({ read }))),
			),
			Subscription.make('workspace-setup', [taskId], ([id]) =>
				taskWorkspaceSetupSourceStream(id).pipe(Stream.map((source) => Message.ChangedSetupSource({ source }))),
			),
			Subscription.make(
				'github-status',
				gitHubStatusStream().pipe(Stream.map((github) => Message.ChangedGitHubStatus({ github }))),
			),
			Subscription.make('github-failing-checks', [githubScopeKey], ([key]) =>
				gitHubPanelFailingChecksStream(key).pipe(
					Stream.map((count) => Message.ChangedGitHubFailingChecks({ count })),
				),
			),
			Subscription.make('github-attention', [githubScopeKey], ([key]) =>
				gitHubPanelAttentionStream(key).pipe(
					Stream.map((attention) => Message.ChangedGitHubAttention({ attention })),
				),
			),
			// Tab-gated selector: while another tab is showing, this is a constant null so j/k in the stream doesn't update the sidebar.
			Subscription.make('focused-event-id', [activeTab === 'minimap'], ([isMinimap]) =>
				zustandStream(useFocusStore, (state) => (isMinimap ? state.focusedEventId : null)).pipe(
					Stream.map((eventId) => Message.ChangedFocusedEventId({ eventId })),
				),
			),
			Subscription.make(
				'selected-artifact-id',
				zustandStream(useArtifactViewerStore, (state) => state.selectedArtifactId).pipe(
					Stream.map((artifactId) => Message.ChangedSelectedArtifactId({ artifactId })),
				),
			),
			Subscription.make(
				'diff-viewer-enabled',
				zustandStream(useSettingsStore, (state) => state.diffViewerEnabled).pipe(
					Stream.map((enabled) => Message.ChangedDiffViewerEnabled({ enabled })),
				),
			),
			Subscription.make(
				'scratch-pad-enabled',
				zustandStream(useSettingsStore, (state) => state.scratchPadEnabled).pipe(
					Stream.map((enabled) => Message.ChangedScratchPadEnabled({ enabled })),
				),
			),
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map(({ user }) => user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Message.ChangedUserId({ userId })),
				),
			),
			// Cycling works from anywhere on the session page: the artifact panel and its review boundary replace
			// SESSION_DETAIL as the active scope, so register in all three. While a viewer is open, s/shift+s close it instead
			// (useSessionHotkeys), so this yields to avoid double-handling the same keypress.
			cycleEnabled &&
				Subscription.make(
					'cycle-forward-hotkey',
					appHotkeyStream('s', { preventDefault: true, scopes: CYCLE_SCOPES }).pipe(
						Stream.map(() => Message.PressedCycleForward()),
					),
				),
			cycleEnabled &&
				Subscription.make(
					'cycle-backward-hotkey',
					appHotkeyStream('shift+s', { preventDefault: true, scopes: CYCLE_SCOPES }).pipe(
						Stream.map(() => Message.PressedCycleBackward()),
					),
				),
			minimapKeysEnabled &&
				Subscription.make(
					'minimap-next-hotkey',
					appHotkeyStream('j', MINIMAP_HOTKEY_OPTIONS).pipe(
						Stream.map(() => Message.PressedNextMinimapEvent()),
					),
				),
			minimapKeysEnabled &&
				Subscription.make(
					'minimap-previous-hotkey',
					appHotkeyStream('k', MINIMAP_HOTKEY_OPTIONS).pipe(
						Stream.map(() => Message.PressedPreviousMinimapEvent()),
					),
				),
			needsMinimapTab &&
				Subscription.make('needs-minimap-tab', [activeTab], () => Stream.make(Message.NeededMinimapTab())),
			needsAutoExpand && Subscription.make('auto-expand-artifacts', Stream.make(Message.AppliedAutoExpand())),
		]
	},
	view: (h, model) => {
		const { detail, taskDiffReview, visibilityStore } = h.props
		const derived = deriveOf(h.props, model)
		const { session, artifactPanel, fork, hasTaskEditPermission } = detail
		const { artifactHost, taskId, task, isProjectWorkspace, workspaceSetup } = derived

		if (artifactHost.sidebarContent === 'fork') {
			return ForkSelectorPanel(h, {
				props: {
					events: fork.forkableMessages,
					selectedEventId: fork.selectedForkEventId,
					firstUserMessageId: fork.firstUserMessageId,
				},
				onEmit: {
					RequestedSelectEvent: ({ eventId }) => Message.RequestedForkSelectEvent({ eventId }),
					RequestedCancel: () => Message.RequestedForkCancel(),
					RequestedConfirmSelection: () => Message.RequestedForkConfirm(),
				},
			})
		}

		const presentation = artifactHost.presentation
		return SidebarWidget(h, {
			props: {
				sessionPresentation: presentation
					? { mode: presentation.mode, isFullscreen: presentation.isFullscreen }
					: undefined,
				activeTab: derived.activeTab,
				events: derived.minimapEvents,
				focusedEventId: model.focusedEventId,
				isRunning: session.status === 'running',
				todos: derived.todos,
				artifacts: artifactPanel.sessionArtifacts,
				workingDirectory: session.working_directory ?? undefined,
				currentUserId: model.userId ?? undefined,
				deletedArtifacts: model.deletedRows?.data ?? EMPTY_FLAGS,
				workspaceState: task?.workspace_state ?? null,
				workspaceHosts: derived.workspaceHosts,
				hasWorkspaceContent: isProjectWorkspace && Boolean(taskId),
				workflowSessions: EMPTY_FLAGS,
				workflowPhases: EMPTY_FLAGS,
				tipPhase: derived.activeTipPhase,
				taskId,
				scratchPadStorageKey: `riptide-scratch-pad.${taskId ? `task.${taskId}` : `session.${session.id}`}`,
				scratchPadEnabled: model.scratchPadEnabled,
				hasChangedFiles: Boolean(taskDiffReview?.files.rows.length),
				githubTab: derived.githubTab,
				pendingScrollCommentId: artifactPanel.pendingScrollCommentId,
				canDeleteArtifacts: hasTaskEditPermission,
				// The caller draws tab bodies (the GitHub, Changes and Diffs tabs).
				hasChildren: true,
			},
			onEmit: { RequestedTab: ({ tab }) => Message.RequestedTab({ tab }) },
			view: (sidebar) =>
				SidebarWidgetView(h, sidebar, {
					onEventClick: (eventId) => Message.RequestedMinimapEvent({ eventId }),
					onArtifactClick: (artifactId) => Message.RequestedArtifact({ artifactId }),
					onArtifactSelect: (artifactId) => Message.RequestedArtifact({ artifactId }),
					onArtifactClose: Message.RequestedCloseArtifact(),
					onArtifactViewMode: (mode) => Message.RequestedArtifactViewMode({ mode }),
					onDeletedArtifactClick: (artifactId) => Message.RequestedArtifact({ artifactId }),
					onArtifactScrollComplete: Message.FinishedCommentScroll(),
					onEnterPresentation: Message.RequestedEnterPresentation(),
					onExitPresentation: Message.RequestedExitPresentation(),
					onRegisterPresentationHandle: (handle) => Message.RegisteredPresentationHandle({ handle }),
					onCopyWorkspaceNode: (node) => Message.RequestedCopyWorkspaceNode({ node }),
					onTipDontShowAgain: Message.RequestedTipDontShowAgain(),
					onScratchPadCycleForward: Message.PressedCycleForward(),
					onScratchPadCycleBackward: Message.PressedCycleBackward(),
					onAutoAdvanceToggle: () => undefined,
					workspaceContent:
						isProjectWorkspace && taskId ? WiredProjectWorkspaceTab(h, { props: { taskId } }) : undefined,
					workspaceSetupContent: (hostId, localPath) =>
						taskId && task && hostId === workspaceSetup.activeHostId
							? WiredWorkspaceSetupStatus(h, {
									key: `setup-${hostId}-${localPath}`,
									props: {
										taskId,
										taskName: task.name,
										setup: workspaceSetup,
										workspaceSpec: task.workspace_spec,
										hasSession: true,
										localPath,
									},
								})
							: undefined,
					workspaceHostAction: (hostId) =>
						taskId && task && hostId === workspaceSetup.activeHostId
							? WiredWorkspaceSetupStatus(h, {
									key: `action-${hostId}`,
									props: {
										taskId,
										taskName: task.name,
										setup: workspaceSetup,
										workspaceSpec: task.workspace_spec,
										renderEditTrigger: true,
									},
								})
							: undefined,
					children: (tabs) => {
						const diffTabs =
							taskDiffReview !== null && visibilityStore !== null
								? SessionDiffSidebarTabs(h, tabs, {
										activeTab: derived.activeTab,
										model: taskDiffReview,
										sessionId: session.id,
										visibilityStore,
										onOpenPlacement: (placement) => Message.RequestedOpenPlacement({ placement }),
										onReviewClose: () => Message.RequestedReviewClose(),
									})
								: []
						const githubContent = derived.githubTab
							? WiredGitHubTab(h, tabs, {
									props: {
										scope: derived.githubScope,
										workspaceRevision: derived.workspaceRevision,
										deliverySessionId: session.id,
									},
								})
							: undefined
						return [githubContent, ...diffTabs]
					},
				}),
		})
	},
})
