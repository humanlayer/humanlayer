import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ArtifactFullscreenModal } from '@humanlayer/ui/components/artifact-fullscreen-modal.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import {
	ResizableCommand,
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import type { IconNode } from 'lucide'
import type { PanelImperativeHandle } from 'react-resizable-panels'

import { AppBreadcrumb } from '@/components/AppBreadcrumb.ui'
import { ArtifactFullscreenPanel } from '@/components/ArtifactFullscreenPanel.ui'
import { DeepLinkArtifactApplier } from '@/components/DeepLinkArtifactApplier.ui'
import { DiffFullscreenReview } from '@/components/diffs/DiffFullscreenReview.ui'
import { TaskDiffReviewWorkspace } from '@/components/diffs/TaskDiffReviewWorkspace.ui'
import { TaskDiffReads, TaskDiffScope, TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { TaskMainDiffReviewSurface } from '@/components/diffs/TaskMainDiffReviewSurface.ui'
import {
	Fragment,
	makeOutbox,
	memoFields,
	memoLast,
	type Outbox,
	outboxStream,
	RunProviderEffect,
	SessionDiffContextProvider,
	SessionDiffReviewOwner,
} from '@/components/session-detail/SessionDetailProvider.ui'
import type { TableSession } from '@/components/session-table/types'
import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { TaskDetailLoading, TaskDetailNotFound } from '@/components/task-detail/TaskDetailPlaceholders.ui'
import { TaskSessionsArea } from '@/components/task-detail/TaskSessionsArea.ui'
import { TASK_SIDEBAR_PANEL_CONFIG, TaskSidebarPanel } from '@/components/task-detail/TaskSidebarPanel.ui'
import { TaskArchivedBanner, TaskSummaryCard } from '@/components/task-detail/TaskSummaryCard.ui'
import { consumeWorkspaceFocusRequest } from '@/components/task-detail/workspace-focus-request'
import { TerminalPanel } from '@/components/Terminal/TerminalPanel.ui'
import { AuthBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import type { TaskDiffDeepLinkSearch } from '@/hooks/diffs/useTaskDiffDeepLinkTarget'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'
import {
	archiveBindingStream,
	readArchiveBinding,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import { artifactDownloadUrlsStream } from '@/hooks/live-queries/useArtifactDownloadUrls.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { deletedTaskArtifactsStream, taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactsPrefetchStream } from '@/hooks/live-queries/useTaskArtifactsPrefetch.ui'
import {
	type TaskWorkspaceSetupSource,
	noTaskWorkspaceSetupSource,
	taskWorkspaceSetupSourceStream,
} from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { syncAuthReadyStream } from '@/hooks/session-detail/useSessionDetailData.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useHoverCardStore } from '@/hooks/stores/hoverCardStore'
import { useRightSidebarSizeStore } from '@/hooks/stores/rightSidebarSizeStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { useUnreadStore } from '@/hooks/stores/unreadStore'
import { archiveTask } from '@/hooks/task-detail/useTaskArchive.ui'
import {
	applyDeepLinkArtifact,
	artifactPanelHotkeyStream,
	artifactViewerStream,
	changeSidebarTab,
	closeArtifactPanel,
	createRightSidebarController,
	effectiveViewModeOf,
	focusWorkspace,
	type RightSidebarController,
	rightSidebarLayoutOf,
	rightSidebarModeOf,
	type RightSidebarSizes,
	rightSidebarSizesStream,
	readStoredString,
	restoreDeletedArtifact,
	savedArtifactKey,
	seedArtifactSelection,
	selectArtifact,
	selectedArtifactImageUrlStream,
	sidebarArtifactsOf,
	sidebarTabKey,
	sidebarTabOf,
	storedSavedArtifactIdStream,
	storedSidebarTabStream,
	toggleArtifactFullscreen,
	ArtifactPanelHotkeyPress,
} from '@/hooks/task-detail/useTaskArtifactPanel.ui'
import type { TaskDetailTask } from '@/hooks/task-detail/useTaskDetailData.ui'
import {
	hasWorkflowGraphOf,
	taskDetailDataOf,
	taskDetailOrgAclsStream,
	taskDetailSessionsStream,
	taskDetailTaskStream,
	taskDetailUserAclsStream,
} from '@/hooks/task-detail/useTaskDetailData.ui'
import {
	copyTaskDeepLinkEffect,
	runTaskDetailEscapeEffect,
	TaskDetailEscapeStep,
	taskDetailHotkeyStream,
	TaskDetailHotkeyPress,
	taskDetailRenameTarget,
} from '@/hooks/task-detail/useTaskDetailHotkeys.ui'
import { recordTaskVisitEffect, taskDetailPaletteActions } from '@/hooks/task-detail/useTaskDetailPageState.ui'
import {
	activateDraft,
	activateSession,
	archiveFocusedSession,
	archiveSession,
	createSession,
	focusFirstSession,
	focusLastSession,
	focusNextSession,
	focusPreviousSession,
	hasFocusedSessionStream,
	saveSessionTitle,
	taskSessionsHotkeyStream,
	TaskSessionsHotkeyPress,
	taskSessionsKeysEnabledStream,
	toggleBypassPermissions,
	activateFocusedSession,
} from '@/hooks/task-detail/useTaskSessionsTable.ui'
import {
	openEditorHotkeyStream,
	openWorkingDirectoryEffect,
	readTerminalOpen,
	setTerminalOpenEffect,
	terminalHotkeyApplies,
	terminalOpenStream,
	terminalToggleHotkeyStream,
	toggleTerminalEffect,
	toggleTerminalFromPaletteEffect,
} from '@/hooks/task-detail/useTaskTerminal.ui'
import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { keybindingDisplaysStream, readKeybindingDisplays } from '@/hooks/useKeybindingDisplays.ui'
import { taskUserSettingsStream } from '@/hooks/useTaskSettings.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import type { KeybindingDisplays } from '@/hotkeysCatalog'
import { copyFilePath, openFileInEditor } from '@/lib/file-opener'
import { isDesktop } from '@/lib/utils'

export type ResolvedTaskDiffDeepLinkTarget = Exclude<
	NonNullable<TaskDiffReviewModel['deepLinkTarget']>,
	{ status: 'pending' }
>

export function hasResolvedDiffDeepLinkTarget(
	target: TaskDiffReviewModel['deepLinkTarget'],
): target is ResolvedTaskDiffDeepLinkTarget {
	return target !== null && target.status !== 'pending'
}

export function getDiffDeepLinkApplicationKey(target: ResolvedTaskDiffDeepLinkTarget): string {
	return [target.presentation, target.requestedFileId ?? '', target.requestedCommentId ?? '', target.status].join(':')
}

// -- Shared with the session page -------------------------------------------------------------------------------------

/**
 * `<HotkeyScopeBoundary scope isActive rootScopeDisabled componentName>` for a view that cannot wrap children in a
 * component: the scope is pushed while `isActive` and released after. It draws nothing. Draw it first among its siblings.
 */
export const ActiveHotkeyScope = Html.component({
	name: 'ActiveHotkeyScope',
	props: Schema.Struct({
		scope: opaque<HotkeyScope>(),
		isActive: Schema.Boolean,
		rootScopeDisabled: Schema.optional(Schema.Boolean),
		componentName: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: ($) => $.set({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [
		props.isActive &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: props.scope,
					rootScopeDisabled: props.rootScopeDisabled,
					componentName: props.componentName,
				}),
			),
	],
	view: (h) => h.text(''),
})

// What the panel's imperative handle (`panelRef`) was, as a request the owner of the resizable group turns into the group's
// `command` prop. Requests queue: the group runs one command at a time, and a resize follows the expand it needs.
export const PanelRequest = Schema.Struct({
	action: Schema.Literals(['collapse', 'expand', 'resize']),
	size: Schema.optional(Schema.Union([Schema.Number, Schema.String])),
})
export type PanelRequest = typeof PanelRequest.Type

export interface PanelCommands {
	readonly seq: number
	readonly pending: ReadonlyArray<typeof ResizableCommand.Type>
}

export const noPanelCommands: PanelCommands = { seq: 0, pending: [] }

export const queuePanelCommand = (queue: PanelCommands, panel: string, request: PanelRequest): PanelCommands => {
	const seq = queue.seq + 1
	return {
		seq,
		pending: [...queue.pending, { token: `${panel}-${seq}`, action: request.action, panel, size: request.size }],
	}
}

export const settlePanelCommand = (queue: PanelCommands, token: string): PanelCommands => ({
	seq: queue.seq,
	pending: queue.pending.filter((command) => command.token !== token),
})

export type SidebarPanelHandle = Pick<PanelImperativeHandle, 'isCollapsed' | 'expand' | 'resize' | 'collapse'>

// `isCollapsed` is the last collapsed state the group reported for the panel.
export const makeSidebarPanelHandle = (input: {
	readonly collapsed: { current: boolean }
	readonly request: (request: PanelRequest) => void
}): SidebarPanelHandle => ({
	isCollapsed: () => input.collapsed.current,
	collapse: () => input.request({ action: 'collapse' }),
	expand: () => input.request({ action: 'expand' }),
	resize: (size) => input.request({ action: 'resize', size }),
})

// -- Props, events, messages ---------------------------------------------------------------------------------------------

type PaletteIconData = readonly [string, IconNode]
type SelectedArtifactRead = Stream.Success<ReturnType<typeof artifactContentStream>>
type ViewerFields = Stream.Success<typeof artifactViewerStream>

export const DesktopTaskDetailPageProps = Schema.Struct({
	taskId: Schema.String,
	from: Schema.optional(Schema.Literals(['archive-tasks'])),
	searchArtifactId: Schema.NullOr(Schema.String),
	searchCommentId: Schema.NullOr(Schema.String),
	searchFullscreen: Schema.NullOr(Schema.Boolean),
	searchDiff: Schema.NullOr(opaque<TaskDiffDeepLinkSearch>()),
	searchFocus: Schema.optional(Schema.Literals(['workspace'])),
	// The command palette's registry still takes React icon components: the caller turns each action's icon data into one.
	paletteIcon: Schema.optional(opaque<(icon: PaletteIconData) => CommandPaletteAction['icon']>()),
})
type PageProps = typeof DesktopTaskDetailPageProps.Type

const SidebarTabSchema = opaque<SidebarTab>()
const ArchiveBindingSchema = Schema.Literals(['e', 'mod+e'])

// Everything the body draws from, derived by the page that owns the state.
interface PageView {
	readonly taskId: string
	readonly from: 'archive-tasks' | undefined
	readonly task: TaskDetailTask
	readonly data: ReturnType<typeof taskDetailDataOf>
	readonly sessions: TableSession[]
	readonly canEditTask: boolean
	readonly canShowTerminalPanel: boolean
	readonly resolvedWorkingDirectory: string | null
	readonly isTerminalOpen: boolean
	readonly editingSessionId: string | null
	readonly summaryCommand:
		| { readonly id: number; readonly action: 'startEditName' | 'startEditDirectory' }
		| undefined
	readonly keybindingDisplays: KeybindingDisplays
	readonly sidebarArtifacts: ReturnType<typeof sidebarArtifactsOf>
	readonly deletedArtifacts: ReadonlyArray<TaskArtifact>
	readonly sidebarTab: SidebarTab
	readonly rightSidebarMode: 'normal' | 'artifact'
	readonly hasUserChosenSidebarTab: boolean
	readonly selectedArtifactId: string | null
	readonly selectedArtifact: SelectedArtifactRead['artifact']
	readonly selectedArtifactImageUrl: string | null
	readonly viewMode: ArtifactViewMode
	readonly isFullscreen: boolean
	readonly isFullscreenModalOpen: boolean
	readonly isSidebarCollapsed: boolean
	readonly isSidebarCollapsedNow: () => boolean
	readonly pendingScrollCommentId: string | null
	readonly searchArtifactId: string | null
	readonly searchCommentId: string | null
	readonly searchFullscreen: boolean | null
	readonly defaultLayout: Readonly<Record<string, number>>
	readonly panelCommand: typeof ResizableCommand.Type | undefined
	readonly diffFullscreenOpen: boolean
}

export const TaskDetailBodyEvents = UiSchema.TaggedEnum({
	RequestedCreateSession: {},
	RequestedFocusWorkspace: {},
	RequestedToggleTerminal: {},
	RequestedCloseTerminal: {},
	RequestedOpenTerminal: {},
	RequestedChangeEditing: { sessionId: Schema.NullOr(Schema.String) },
	RequestedActivateSession: { session: opaque<TableSession>() },
	RequestedActivateDraft: { session: opaque<TableSession>() },
	RequestedSaveTitle: { sessionId: Schema.String, title: Schema.String },
	RequestedArchiveSession: { session: opaque<TableSession>() },
	RequestedToggleBypass: { session: opaque<TableSession>() },
	RequestedUnarchiveTask: {},
	RequestedToggleRightSidebar: {},
	RequestedChangeSidebarTab: { tab: SidebarTabSchema },
	RequestedOpenArtifact: { artifactId: Schema.String },
	RequestedCloseArtifactPanel: {},
	RequestedCollapseSidebar: {},
	RequestedExpandSidebar: {},
	RequestedExpandSidebarPanel: {},
	RequestedClearPendingScroll: {},
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedCloseFullscreen: {},
	RequestedSetFullscreenModalOpen: { open: Schema.Boolean },
	RequestedApplyArtifactDeepLink: {
		artifactId: Schema.String,
		commentId: Schema.optional(Schema.String),
		fullscreen: Schema.optional(Schema.Boolean),
	},
	ResizedSidebar: { asPercentage: Schema.Number, collapsed: Schema.Boolean },
	HandledPanelCommand: { token: Schema.String },
	ChangedSummaryEditing: { isEditing: Schema.Boolean },
})
type BodyEvent = typeof TaskDetailBodyEvents.Type
const BodyEvents = TaskDetailBodyEvents

// -- Small children --------------------------------------------------------------------------------------------------------

export const AppliedDiffDeepLinkEvents = UiSchema.TaggedEnum({
	Applied: { target: opaque<ResolvedTaskDiffDeepLinkTarget>() },
})

// `TaskDiffDeepLinkPresentationApplier`: `useMountEffect(() => onApply(target))` in a component that drew nothing. A new
// `key` is a new application.
export const DiffDeepLinkPresentationApplier = Html.component({
	name: 'TaskDiffDeepLinkPresentationApplier',
	props: Schema.Struct({ target: opaque<ResolvedTaskDiffDeepLinkTarget>() }),
	model: Schema.Struct({}),
	message: Schema.Never,
	events: AppliedDiffDeepLinkEvents,
	restore: false,
}).make({
	init: ($) => $.set({}).emit(AppliedDiffDeepLinkEvents.Applied({ target: $.props.target })),
	update: ($) => $.model,
	view: (h) => h.text(''),
})

const FocusRequestEvents = UiSchema.TaggedEnum({ RequestedFocus: {} })

// Consumes `?focus=workspace` once: asks for the workspace tab and drops the param from the URL.
const ConsumeWorkspaceFocusRequest = Command.make(
	'app/task-detail/ConsumeWorkspaceFocusRequest',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		Effect.sync(() => {
			consumeWorkspaceFocusRequest(
				'workspace',
				() => undefined,
				(options) => {
					void readRouter().navigate(options)
				},
				taskId,
			)
			return Component.noop
		}),
)

const WorkspaceFocusRequest = Html.component({
	name: 'WorkspaceFocusRequest',
	props: Schema.Struct({ taskId: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	events: FocusRequestEvents,
	restore: false,
}).make({
	init: ($) =>
		$.set({})
			.emit(FocusRequestEvents.RequestedFocus())
			.run(ConsumeWorkspaceFocusRequest.make({ taskId: $.props.taskId })),
	update: ($) => $.model,
	view: (h) => h.text(''),
})

// -- The task diff review of the page ------------------------------------------------------------------------------------

// `TaskDiffPageReview`: the review model of the task, shared with what is drawn inside. The editor and clipboard actions
// need the task's directories, which the page passes in.
const TaskReviewHost = <Msg, R = never>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: {
			readonly taskId: string
			readonly searchDiff: TaskDiffDeepLinkSearch | null
			readonly workingDir: string | null
			readonly workspaceBaseDir?: string | undefined
		}
		readonly slots: { readonly children?: View.Input<Msg, R> }
	},
) => {
	const { taskId, workingDir, workspaceBaseDir } = input.props
	return TaskDiffReads(h, {
		props: {},
		view: (reads) =>
			SessionDiffReviewOwner(h, {
				key: taskId,
				props: {
					taskId,
					resource: reads.resource,
					visibilityStore: reads.visibilityStore,
					fileActions: {
						openFileInEditor: (file) => {
							void openFileInEditor({
								filePath: `${file.repoId}/${file.path}`,
								workingDir: workingDir ?? undefined,
								workspaceBaseDir,
							})
						},
						copyFilePath: (file) => {
							void copyFilePath({
								filePath: `${file.repoId}/${file.path}`,
								workingDir: workingDir ?? undefined,
								workspaceBaseDir,
							})
						},
					},
					searchDiff: input.props.searchDiff,
				},
				slots: input.slots,
			}),
	})
}

// -- The body: what is drawn inside the review scope ---------------------------------------------------------------------

const BodyMessage = UiSchema.TaggedEnum({
	Forwarded: { event: opaque<BodyEvent>() },
	AppliedDiffDeepLink: { target: opaque<ResolvedTaskDiffDeepLinkTarget>() },
	RequestedCloseDiffReview: {},
	RequestedFullscreenDiffReview: {},
})
const BMsg = BodyMessage

const forward = (event: BodyEvent) => BMsg.Forwarded({ event })

const RunBodyAction = Command.make(
	'app/task-detail/RunBodyAction',
	{ args: { run: opaque<() => void>() } },
	({ run }) =>
		Effect.sync(() => {
			run()
			return Component.noop
		}),
)

const isModalOpen = (page: PageView) =>
	page.isFullscreenModalOpen && page.selectedArtifact !== null && page.selectedArtifactImageUrl !== null

const TaskDetailBody = Html.component({
	name: 'TaskDetailBody',
	props: Schema.Struct({
		page: opaque<PageView>(),
	}),
	model: Schema.Struct({}),
	message: BodyMessage,
	events: TaskDetailBodyEvents,
	reads: { review: SessionDiffContextProvider, visibility: TaskDiffVisibilityStoreProvider },
	restore: false,
}).make({
	init: ($) => $.set({}),
	update: {
		Forwarded: ($, { event }) => $.emit(event),
		RequestedCloseDiffReview: ($) => {
			const { review } = $.reads
			return $.run(RunBodyAction.make({ run: () => review.closePrimary() }))
		},
		RequestedFullscreenDiffReview: ($) => {
			const { review } = $.reads
			return $.run(RunBodyAction.make({ run: () => review.openFullscreen() }))
		},
		AppliedDiffDeepLink: ($, { target }) => {
			const review: TaskDiffReviewModel = $.reads.review
			const fileId = target.status === 'missing-comment' ? undefined : target.fileId
			if (target.presentation === 'primary') {
				return $.run(RunBodyAction.make({ run: () => review.openIn('primary', fileId ?? undefined) }))
			}
			const open = RunBodyAction.make({ run: () => review.openSidebar(fileId ?? undefined) })
			if (target.presentation === 'sidebar') {
				return $.run(open).emit(
					BodyEvents.RequestedChangeSidebarTab({ tab: 'diffs' }),
					BodyEvents.RequestedExpandSidebarPanel(),
				)
			}
			return $.run(
				open,
				RunBodyAction.make({
					run: () => review.openFullscreen(),
				}),
			)
		},
	},
	view: (h) => {
		const { page } = h.props
		const review = h.reads.review
		const { taskId, task } = page
		const deepLinkTarget = review.deepLinkTarget
		const resolvedTarget = hasResolvedDiffDeepLinkTarget(deepLinkTarget) ? deepLinkTarget : null
		const searchArtifactId = page.searchArtifactId
		const group = ResizablePanelGroup(h, {
			props: {
				orientation: 'horizontal',
				disabled: page.diffFullscreenOpen,
				defaultLayout: page.defaultLayout,
				panels: [{ id: 'main', defaultSize: '80%', minSize: '40%' }, TASK_SIDEBAR_PANEL_CONFIG],
				command: page.panelCommand,
			},
			onEmit: {
				ChangedLayout: () => undefined,
				SettledLayout: () => undefined,
				ResizedPanel: ({ panel, asPercentage, collapsed }) =>
					panel === 'sidebar' ? forward(BodyEvents.ResizedSidebar({ asPercentage, collapsed })) : undefined,
				HandledCommand: ({ token }) => forward(BodyEvents.HandledPanelCommand({ token })),
			},
			view: (group) =>
				ResizableGroupRoot(h, group, { class: 'flex-1 min-h-0' }).children(
					ResizablePanel(h, group, { id: 'main' }).children(
						h.div
							.class(
								`flex h-full min-h-0 flex-col ${page.canShowTerminalPanel && !page.isTerminalOpen ? 'pb-0' : 'pb-4'}`,
							)
							.children(
								// The breadcrumb lives inside the main column (not the app shell) so the right sidebar can run the full window height.
								AppBreadcrumb(h, {
									props: { rightSidebarOpen: !page.isSidebarCollapsed, canToggleRightSidebar: true },
									onEmit: {
										RequestedToggleRightSidebar: () =>
											forward(BodyEvents.RequestedToggleRightSidebar()),
									},
								}),
								h.div.class('flex min-h-0 flex-1 flex-col gap-3 overflow-hidden').children(
									TaskMainDiffReviewSurface({
										active: review.activePlacement === 'primary',
										review: TaskDiffReviewWorkspace(h, {
											props: { model: review, visibilityStore: h.reads.visibility },
											onEmit: {
												RequestedClose: () => BMsg.RequestedCloseDiffReview(),
												RequestedToggleFullscreen: () => BMsg.RequestedFullscreenDiffReview(),
											},
										}),
										overview: Fragment(h, {
											key: 'overview',
											props: {},
											slots: {
												children: [
													task.archived &&
														TaskArchivedBanner(h, {
															canEditTask: page.canEditTask,
															archiveShortcut: page.keybindingDisplays.archive,
															onUnarchive: forward(BodyEvents.RequestedUnarchiveTask()),
														}),
													TaskSummaryCard(h, {
														props: {
															taskId,
															task,
															sessions: page.data.sessions,
															userHostId: page.data.userHostId,
															isOwner: page.data.isOwner,
															canCreateSession: page.data.canCreateSession,
															canEditTask: page.canEditTask,
															workspaceSetupRow: page.data.workspaceSetup.activeRow,
															editingSessionId: page.editingSessionId,
															isTerminalOpen: page.isTerminalOpen,
															command: page.summaryCommand,
														},
														onEmit: {
															RequestedCreateSession: () =>
																forward(BodyEvents.RequestedCreateSession()),
															RequestedWorkspaceFocus: () =>
																forward(BodyEvents.RequestedFocusWorkspace()),
															RequestedToggleTerminal: () =>
																forward(BodyEvents.RequestedToggleTerminal()),
															ChangedEditing: ({ isEditing }) =>
																forward(
																	BodyEvents.ChangedSummaryEditing({ isEditing }),
																),
														},
													}),
													TaskSessionsArea(h, {
														props: {
															taskId,
															taskOwnerUserId: task.resource_owner_user_id,
															sessions: page.sessions,
															isOwner: page.data.isOwner,
															canEditTask: page.canEditTask,
															canCreateSession: page.data.canCreateSession,
															isSidebarCollapsed: page.isSidebarCollapsed,
															editingSessionId: page.editingSessionId,
															shouldIgnoreMouseEvent: () =>
																useFocusStore.getState().focusSource !== 'mouse',
														},
														onEmit: {
															RequestedCreateSession: () =>
																forward(BodyEvents.RequestedCreateSession()),
															RequestedChangeEditing: ({ sessionId }) =>
																forward(
																	BodyEvents.RequestedChangeEditing({ sessionId }),
																),
															RequestedActivateSession: ({ session }) =>
																forward(
																	BodyEvents.RequestedActivateSession({ session }),
																),
															RequestedActivateDraft: ({ session }) =>
																forward(BodyEvents.RequestedActivateDraft({ session })),
															RequestedSaveTitle: ({ sessionId, title }) =>
																forward(
																	BodyEvents.RequestedSaveTitle({ sessionId, title }),
																),
															RequestedOpenArchiveDialog: ({ session }) =>
																forward(
																	BodyEvents.RequestedArchiveSession({ session }),
																),
															RequestedOpenBypassDialog: ({ session }) =>
																forward(BodyEvents.RequestedToggleBypass({ session })),
														},
													}),
												],
											},
										}),
									}),
									review.activePlacement !== 'primary' &&
										page.canShowTerminalPanel &&
										page.resolvedWorkingDirectory !== null &&
										h.div
											.class(
												page.isTerminalOpen
													? 'shrink-0 -mt-3'
													: 'h-4 shrink-0 -mt-3 overflow-visible',
											)
											.children(
												TerminalPanel(h, {
													props: {
														storageKey: `task-${taskId}`,
														workingDirectory: page.resolvedWorkingDirectory,
														isOpen: page.isTerminalOpen,
													},
													onEmit: {
														RequestedClose: () =>
															forward(BodyEvents.RequestedCloseTerminal()),
														RequestedOpen: () =>
															forward(BodyEvents.RequestedOpenTerminal()),
													},
												}),
											),
								),
							),
					),
					ResizableHandle(h, group, { after: 'main', withHandle: true }),
					ResizablePanel(h, group, { id: 'sidebar' }).children(
						TaskSidebarPanel(h, {
							key: taskId,
							props: {
								taskId,
								task,
								data: page.data,
								editingSessionId: page.editingSessionId,
								taskDiffReview: review,
								suppressWorkspaceSetupAutoOpen: !!searchArtifactId,
								sidebarTab: page.sidebarTab,
								selectedArtifactId: page.selectedArtifactId,
								sidebarArtifacts: page.sidebarArtifacts,
								deletedArtifacts: page.deletedArtifacts,
								hasUserChosenSidebarTab: page.hasUserChosenSidebarTab,
								pendingScrollCommentId: page.pendingScrollCommentId,
								rightSidebarMode: page.rightSidebarMode,
								isSidebarCollapsed: page.isSidebarCollapsedNow,
							},
							onEmit: {
								RequestedChangeSidebarTab: ({ tab }) =>
									forward(BodyEvents.RequestedChangeSidebarTab({ tab })),
								RequestedFocusWorkspace: () => forward(BodyEvents.RequestedFocusWorkspace()),
								RequestedOpenArtifact: ({ artifactId }) =>
									forward(BodyEvents.RequestedOpenArtifact({ artifactId })),
								RequestedCloseArtifactPanel: () => forward(BodyEvents.RequestedCloseArtifactPanel()),
								RequestedCollapseSidebar: () => forward(BodyEvents.RequestedCollapseSidebar()),
								RequestedExpandSidebar: () => forward(BodyEvents.RequestedExpandSidebar()),
								RequestedClearPendingScroll: () => forward(BodyEvents.RequestedClearPendingScroll()),
							},
						}),
					),
				),
		})
		return Fragment(h, {
			key: 'body',
			props: {},
			slots: {
				children: [
					ActiveHotkeyScope(h, {
						key: 'task-detail-scope',
						props: {
							scope: HOTKEY_SCOPES.TASK_DETAIL,
							isActive: review.activePresentation !== 'fullscreen',
							componentName: 'TaskDetailPage',
						},
					}),
					resolvedTarget !== null &&
						DiffDeepLinkPresentationApplier(h, {
							key: getDiffDeepLinkApplicationKey(resolvedTarget),
							props: { target: resolvedTarget },
							onEmit: { Applied: ({ target }) => BMsg.AppliedDiffDeepLink({ target }) },
						}),
					searchArtifactId !== null &&
						DeepLinkArtifactApplier(h, {
							key: `${searchArtifactId}:${page.searchCommentId ?? ''}:${page.searchFullscreen ?? false}`,
							props: {
								artifactId: searchArtifactId,
								commentId: page.searchCommentId ?? undefined,
								fullscreen: page.searchFullscreen ?? undefined,
							},
							onEmit: {
								Applied: ({ artifactId, commentId, fullscreen }) =>
									forward(
										BodyEvents.RequestedApplyArtifactDeepLink({
											artifactId,
											commentId,
											fullscreen,
										}),
									),
							},
						}),
					h.div.class('flex flex-col h-full min-w-0 min-h-0').children(group),
					page.isFullscreen &&
						page.selectedArtifactId !== null &&
						ArtifactFullscreenPanel(h, {
							key: page.selectedArtifactId,
							props: {
								artifactId: page.selectedArtifactId,
								taskId,
								resourceOwnerUserId: page.selectedArtifact?.resource_owner_user_id,
								artifact: page.selectedArtifact,
								artifacts: page.sidebarArtifacts,
								imageUrl: page.selectedArtifactImageUrl,
								viewMode: page.viewMode,
							},
							onEmit: {
								RequestedViewMode: ({ mode }) => forward(BodyEvents.RequestedViewMode({ mode })),
								RequestedSelectArtifact: ({ id }) =>
									forward(BodyEvents.RequestedOpenArtifact({ artifactId: id })),
								RequestedClose: () => forward(BodyEvents.RequestedCloseFullscreen()),
							},
						}),
					isModalOpen(page) &&
						ActiveHotkeyScope(h, {
							key: 'artifact-fullscreen-scope',
							props: {
								scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
								isActive: true,
								rootScopeDisabled: true,
								componentName: 'ArtifactFullscreenModal',
							},
						}),
					isModalOpen(page) &&
						page.selectedArtifact !== null &&
						page.selectedArtifactImageUrl !== null &&
						ArtifactFullscreenModal(h, {
							key: 'artifact-fullscreen-modal',
							open: true,
							onOpenChange: (open) => forward(BodyEvents.RequestedSetFullscreenModalOpen({ open })),
							fileName: page.selectedArtifact.file_name ?? '',
							url: page.selectedArtifactImageUrl,
							iframeRenderKey: page.selectedArtifact.last_updated_at?.toString(),
							htmlSandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
						}),
					review.activePresentation === 'fullscreen' && DiffFullscreenReview(h, { props: { model: review } }),
				],
			},
		})
	},
})

// -- The page ------------------------------------------------------------------------------------------------------------

type TaskRead = Stream.Success<ReturnType<typeof taskDetailTaskStream>>
type SessionsRead = Stream.Success<ReturnType<typeof taskDetailSessionsStream>>
type OrgAclsRead = Stream.Success<ReturnType<typeof taskDetailOrgAclsStream>>
type UserAclsRead = Stream.Success<ReturnType<typeof taskDetailUserAclsStream>>
type UserSettingsRead = Stream.Success<ReturnType<typeof taskUserSettingsStream>>
type SummaryCommand = NonNullable<PageView['summaryCommand']>

const PageMessage = UiSchema.TaggedEnum({
	RequestedEffect: { effect: opaque<Effect.Effect<void>>() },
	RequestedPanelRequest: { request: PanelRequest },
	ChangedTask: { read: opaque<TaskRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedSyncAuthReady: { ready: Schema.Boolean },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedOrgAcls: { read: opaque<OrgAclsRead>() },
	ChangedUserAcls: { read: opaque<UserAclsRead>() },
	ChangedUserSettings: { read: opaque<UserSettingsRead>() },
	ChangedWorkspaceSetup: { source: opaque<TaskWorkspaceSetupSource>() },
	ChangedUnread: { ids: opaque<ReadonlySet<string>>() },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedHasFocusedSession: { hasFocus: Schema.Boolean },
	ChangedSessionsKeysEnabled: { enabled: Schema.Boolean },
	ChangedTerminalOpen: { open: Schema.Boolean },
	ChangedArtifacts: { artifacts: opaque<TaskArtifact[]>() },
	ChangedDeletedArtifacts: { artifacts: opaque<TaskArtifact[]>() },
	ChangedStoredSidebarTab: { tab: Schema.NullOr(SidebarTabSchema) },
	ChangedSavedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedViewer: { viewer: opaque<ViewerFields>() },
	ChangedSidebarSizes: { sizes: opaque<RightSidebarSizes>() },
	ChangedSelectedArtifact: { read: opaque<SelectedArtifactRead>() },
	ChangedSelectedArtifactImageUrl: { url: Schema.NullOr(Schema.String) },
	ChangedHoverCardActive: { active: Schema.Boolean },
	ChangedArchiveBinding: { binding: ArchiveBindingSchema },
	ChangedKeybindingDisplays: { displays: opaque<KeybindingDisplays>() },
	ChangedDiffFullscreenOpen: { open: Schema.Boolean },
	PressedTaskDetailKey: { press: opaque<TaskDetailHotkeyPress>() },
	PressedSessionsKey: { press: opaque<TaskSessionsHotkeyPress>() },
	PressedArtifactKey: { press: opaque<ArtifactPanelHotkeyPress>() },
	PressedToggleTerminal: {},
	PressedOpenEditor: {},
	PickedPaletteAction: { id: Schema.String },
	ReceivedBodyEvent: { event: opaque<BodyEvent>() },
})
type PageMessage = typeof PageMessage.Type
const Msg = PageMessage

const RunPageEffect = RunProviderEffect

const readViewer = (): ViewerFields => {
	const { selectedArtifactId, viewMode, isFullscreen, isFullscreenModalOpen } = useArtifactViewerStore.getState()
	return { selectedArtifactId, viewMode, isFullscreen, isFullscreenModalOpen }
}

const readSizes = (): RightSidebarSizes => {
	const { currentSizePercent, normalSizePercent, artifactSizePercent } = useRightSidebarSizeStore.getState()
	return { currentSizePercent, normalSizePercent, artifactSizePercent }
}

const readUserId = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const makeMemo = () => ({
	data: memoFields(taskDetailDataOf),
	sidebarArtifacts: memoLast(sidebarArtifactsOf),
})
type PageMemo = ReturnType<typeof makeMemo>

const PageModel = Schema.Struct({
	taskRead: opaque<TaskRead>(),
	sessionsRead: opaque<SessionsRead>(),
	syncAuthReady: Schema.Boolean,
	userId: Schema.NullOr(Schema.String),
	orgAclsRead: opaque<OrgAclsRead>(),
	userAclsRead: opaque<UserAclsRead>(),
	userSettingsRead: opaque<UserSettingsRead>(),
	workspaceSetupSource: opaque<TaskWorkspaceSetupSource>(),
	unreadSessionIds: opaque<ReadonlySet<string>>(),
	user: opaque<UserInfoState>(),
	editingSessionId: Schema.NullOr(Schema.String),
	hasFocusedSession: Schema.Boolean,
	sessionsKeysEnabled: Schema.Boolean,
	isTerminalOpen: Schema.Boolean,
	artifacts: opaque<TaskArtifact[]>(),
	deletedArtifacts: opaque<TaskArtifact[]>(),
	storedSidebarTab: Schema.NullOr(SidebarTabSchema),
	savedArtifactId: Schema.NullOr(Schema.String),
	hasUserChosenSidebarTab: Schema.Boolean,
	viewer: opaque<ViewerFields>(),
	sizes: opaque<RightSidebarSizes>(),
	selectedArtifactRead: opaque<SelectedArtifactRead>(),
	selectedArtifactImageUrl: Schema.NullOr(Schema.String),
	pendingScrollCommentId: Schema.NullOr(Schema.String),
	hasActiveCommentHoverCard: Schema.Boolean,
	archiveBinding: ArchiveBindingSchema,
	keybindingDisplays: opaque<KeybindingDisplays>(),
	summaryEditing: Schema.Boolean,
	summaryCommand: opaque<SummaryCommand | undefined>(),
	diffFullscreenOpen: Schema.Boolean,
	defaultLayout: opaque<Readonly<Record<string, number>>>(),
	sidebar: opaque<RightSidebarController>(),
	sidebarHandle: opaque<SidebarPanelHandle>(),
	sidebarCollapsed: opaque<{ current: boolean }>(),
	panelCommands: opaque<PanelCommands>(),
	outbox: opaque<Outbox<PageMessage>>(),
	memo: opaque<PageMemo>(),
})
type PageModel = typeof PageModel.Type

// The page's data, as `useTaskDetailData` returned it.
const dataOf = (model: PageModel) =>
	model.memo.data({
		taskRead: model.taskRead,
		sessionsRead: model.sessionsRead,
		syncAuthReady: model.syncAuthReady,
		userId: model.userId ?? undefined,
		orgAcls: model.orgAclsRead.data,
		userAcls: model.userAclsRead.data,
		userSettings: model.userSettingsRead.data?.[0],
		workspaceSetupSource: model.workspaceSetupSource,
		unreadSessionIds: model.unreadSessionIds,
	})

const selectedArtifactOf = (model: PageModel) => model.selectedArtifactRead.artifact

const panelOf = (model: PageModel) => {
	const sidebarArtifacts = model.memo.sidebarArtifacts(model.artifacts)
	const sidebarTab = sidebarTabOf({
		storedSidebarTab: model.storedSidebarTab,
		hasWorkflowGraph: hasWorkflowGraphOf(model.taskRead.data?.[0]),
		sidebarArtifactCount: sidebarArtifacts.length,
	})
	return {
		sidebarArtifacts,
		sidebarTab,
		rightSidebarMode: rightSidebarModeOf(model.viewer.selectedArtifactId, sidebarTab),
	}
}

const paletteOf = (model: PageModel, props: PageProps) => {
	const data = dataOf(model)
	return taskDetailPaletteActions({
		taskId: props.taskId,
		canEditTask: data.canEditTask,
		canCreateSession: data.canCreateSession,
		keybindingDisplays: model.keybindingDisplays,
		toggleTerminal: () => undefined,
		openWorkingDirectory: () => undefined,
		archiveTask: () => undefined,
		createSession: () => undefined,
		startEditName: () => undefined,
		startEditDirectory: () => undefined,
		resolvedWorkingDirectory: data.resolvedWorkingDirectory,
	})
}

const nextSummaryCommand = (model: PageModel, action: SummaryCommand['action']): SummaryCommand => ({
	id: (model.summaryCommand?.id ?? 0) + 1,
	action,
})

/**
 * The task detail page of the desktop layout: the task summary, its sessions, the diff review, the terminal and the right
 * sidebar in a resizable group, with the page's hotkeys, palette actions and artifact deep links. It owns what
 * `useTaskDetailPageState`, `useTaskArtifactPanel` and `useTaskDetailHotkeys` kept.
 *
 * Draw it as `DesktopTaskDetailPage(h, { key: taskId, props: { taskId, from, searchArtifactId, searchCommentId,
 * searchFullscreen, searchDiff, searchFocus, paletteIcon? } })`. `TaskPermissionsActions` is drawn by the review owner, after
 * the page's content. The sidebar panel's imperative handle is a request queue on the group's `command` prop.
 */
export const DesktopTaskDetailPage = Html.component({
	name: 'DesktopTaskDetailPage',
	props: DesktopTaskDetailPageProps,
	model: PageModel,
	message: PageMessage,
	restore: false,
}).make({
	init: ($) => {
		const { taskId } = $.props
		const outbox = makeOutbox<PageMessage>()
		const sizes = readSizes()
		const savedArtifactId = readStoredString(savedArtifactKey(taskId))
		const collapsed = { current: sizes.currentSizePercent === 0 }
		const handle = makeSidebarPanelHandle({
			collapsed,
			request: (request) => {
				outbox.send?.(Msg.RequestedPanelRequest({ request }))
			},
		})
		// SAFETY: `createRightSidebarController` calls only `isCollapsed`, `expand`, `resize` and `collapse` of the panel.
		const sidebar = createRightSidebarController(() => handle as PanelImperativeHandle)
		const viewer = readViewer()
		return $.set({
			taskRead: noLiveQueryRead(),
			sessionsRead: noLiveQueryRead(),
			syncAuthReady: hasBridge(SyncInternalBridge)
				? (readBridge(SyncInternalBridge)?.syncAuthReady ?? false)
				: false,
			userId: readUserId(),
			orgAclsRead: noLiveQueryRead(),
			userAclsRead: noLiveQueryRead(),
			userSettingsRead: noLiveQueryRead(),
			workspaceSetupSource: noTaskWorkspaceSetupSource,
			unreadSessionIds: useUnreadStore.getState().unreadSessionIds,
			user: {
				dbOrganizationId: undefined,
				userId: undefined,
				commitTrackingEnabled: false,
				prTrackingEnabled: false,
				isLoading: true,
			},
			editingSessionId: null,
			hasFocusedSession: useFocusStore.getState().focusedSessionId !== null,
			sessionsKeysEnabled: useFocusStore.getState().focusedArea !== 'RIGHT_PANE',
			isTerminalOpen: readTerminalOpen(taskId),
			artifacts: [],
			deletedArtifacts: [],
			// SAFETY: only `setStoredSidebarTab` writes this key, with a SidebarTab.
			storedSidebarTab: readStoredString(sidebarTabKey(taskId)) as SidebarTab | null,
			savedArtifactId,
			hasUserChosenSidebarTab: false,
			viewer,
			sizes,
			selectedArtifactRead: { artifact: null, isLoading: false },
			selectedArtifactImageUrl: null,
			pendingScrollCommentId: null,
			hasActiveCommentHoverCard: useHoverCardStore.getState().activeGutterInfo !== null,
			archiveBinding: readArchiveBinding(),
			keybindingDisplays: readKeybindingDisplays(),
			summaryEditing: false,
			summaryCommand: undefined,
			diffFullscreenOpen: useTaskDiffReviewStore.getState().fullscreenDialogOpen,
			defaultLayout: rightSidebarLayoutOf({ sizes, savedArtifactId }).rightSidebarDefaultLayout,
			sidebar,
			sidebarHandle: handle,
			sidebarCollapsed: collapsed,
			panelCommands: noPanelCommands,
			outbox,
			memo: makeMemo(),
		}).run(
			RunPageEffect.make({ effect: recordTaskVisitEffect(taskId) }),
			RunPageEffect.make({
				effect: storedSavedArtifactIdStream(taskId).pipe(
					Stream.take(1),
					Stream.runForEach((saved) =>
						seedArtifactSelection({
							taskId,
							searchArtifactId: $.props.searchArtifactId ?? undefined,
							savedArtifactId: saved,
						}),
					),
				),
			}),
		)
	},
	update: {
		RequestedEffect: ($, { effect }) => $.run(RunPageEffect.make({ effect })),
		RequestedPanelRequest: ($, { request }) =>
			$.evolve({ panelCommands: (queue) => queuePanelCommand(queue, 'sidebar', request) }),
		ChangedTask: ($, { read }) => $.evolve({ taskRead: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessionsRead: read }),
		ChangedSyncAuthReady: ($, { ready }) => $.evolve({ syncAuthReady: ready }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedOrgAcls: ($, { read }) => $.evolve({ orgAclsRead: read }),
		ChangedUserAcls: ($, { read }) => $.evolve({ userAclsRead: read }),
		ChangedUserSettings: ($, { read }) => $.evolve({ userSettingsRead: read }),
		ChangedWorkspaceSetup: ($, { source }) => $.evolve({ workspaceSetupSource: source }),
		ChangedUnread: ($, { ids }) => $.evolve({ unreadSessionIds: ids }),
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedHasFocusedSession: ($, { hasFocus }) => $.evolve({ hasFocusedSession: hasFocus }),
		ChangedSessionsKeysEnabled: ($, { enabled }) => $.evolve({ sessionsKeysEnabled: enabled }),
		ChangedTerminalOpen: ($, { open }) => $.evolve({ isTerminalOpen: open }),
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ artifacts }),
		ChangedDeletedArtifacts: ($, { artifacts }) => $.evolve({ deletedArtifacts: artifacts }),
		ChangedStoredSidebarTab: ($, { tab }) => $.evolve({ storedSidebarTab: tab }),
		ChangedSavedArtifactId: ($, { artifactId }) => $.evolve({ savedArtifactId: artifactId }),
		ChangedViewer: ($, { viewer }) => $.evolve({ viewer }),
		ChangedSidebarSizes: ($, { sizes }) => $.evolve({ sizes }),
		ChangedSelectedArtifact: ($, { read }) => $.evolve({ selectedArtifactRead: read }),
		ChangedSelectedArtifactImageUrl: ($, { url }) => $.evolve({ selectedArtifactImageUrl: url }),
		ChangedHoverCardActive: ($, { active }) => $.evolve({ hasActiveCommentHoverCard: active }),
		ChangedArchiveBinding: ($, { binding }) => $.evolve({ archiveBinding: binding }),
		ChangedKeybindingDisplays: ($, { displays }) => $.evolve({ keybindingDisplays: displays }),
		ChangedDiffFullscreenOpen: ($, { open }) => $.evolve({ diffFullscreenOpen: open }),
		PressedTaskDetailKey: ($, { press }) => {
			const { taskId, from } = $.props
			const data = dataOf($.model)
			const run = (effect: Effect.Effect<void>) => $.run(RunPageEffect.make({ effect }))
			return TaskDetailHotkeyPress.$match(press, {
				CreateSession: () => run(createSession(taskId)),
				CreateTask: () => run(navigate({ to: '/tasks/new' })),
				ArchiveTask: () => run(archiveTask({ task: data.task, sessions: data.sessions })),
				ArchiveAdoption: () => run(showArchiveAdoptionToastEffect),
				RenameSessionOrTask: ({ focusedSessionId }) => {
					const target = taskDetailRenameTarget({ focusedSessionId, canEditTask: data.canEditTask })
					if (target === 'session') {
						const session = data.sessions.find((candidate) => candidate.id === focusedSessionId)
						return session ? $.evolve({ editingSessionId: session.id }) : $.model
					}
					return target === 'task'
						? $.evolve({ summaryCommand: nextSummaryCommand($.model, 'startEditName') })
						: $.model
				},
				EditDirectory: () => $.evolve({ summaryCommand: nextSummaryCommand($.model, 'startEditDirectory') }),
				CopyPrimaryUrl: () => run(copyTaskDeepLinkEffect(taskId)),
				Escape: ({ step }) => {
					const remaining = () => run(runTaskDetailEscapeEffect(step, from))
					return TaskDetailEscapeStep.$match(step, {
						CloseFullscreen: () => run(closeViewerFullscreen),
						CloseArtifactPanel: () => run(closeArtifactPanel({ taskId, sidebar: $.model.sidebar })),
						CancelSessionEdit: () => $.evolve({ editingSessionId: null }),
						HideCommentHoverCard: remaining,
						ReleaseSpatialFocusFromArtifact: remaining,
						LeftToTaskSummary: remaining,
						ClearFocusedSession: remaining,
						FocusMain: remaining,
						BlurActiveElement: remaining,
						GoBack: remaining,
					})
				},
			})
		},
		PressedSessionsKey: ($, { press }) => {
			const { taskId, from } = $.props
			const sessions = dataOf($.model).sessions
			const user = $.model.user
			return TaskSessionsHotkeyPress.$match(press, {
				FocusNext: () => $.run(RunPageEffect.make({ effect: focusNextSession(sessions) })),
				FocusPrevious: () => $.run(RunPageEffect.make({ effect: focusPreviousSession(sessions) })),
				FocusFirst: () => $.run(RunPageEffect.make({ effect: focusFirstSession(sessions) })),
				FocusLast: () => $.run(RunPageEffect.make({ effect: focusLastSession(sessions) })),
				ActivateFocused: () =>
					$.run(RunPageEffect.make({ effect: activateFocusedSession({ sessions, taskId, from }) })),
				ArchiveFocused: () => $.run(RunPageEffect.make({ effect: archiveFocusedSession(user, sessions) })),
				ArchiveAdoption: () => $.run(RunPageEffect.make({ effect: showArchiveAdoptionToastEffect })),
			})
		},
		PressedArtifactKey: ($, { press }) =>
			ArtifactPanelHotkeyPress.$match(press, {
				Fullscreen: () =>
					$.run(RunPageEffect.make({ effect: toggleArtifactFullscreen(selectedArtifactOf($.model)) })),
				RestoreArtifact: () =>
					$.model.viewer.selectedArtifactId === null
						? $.model
						: $.run(
								RunPageEffect.make({
									effect: restoreDeletedArtifact($.model.viewer.selectedArtifactId),
								}),
							),
			}),
		PressedToggleTerminal: ($) => {
			const data = dataOf($.model)
			return terminalHotkeyApplies(data.canEditTask)
				? $.run(RunPageEffect.make({ effect: toggleTerminalOf($.props.taskId, data) }))
				: $.model
		},
		PressedOpenEditor: ($) =>
			$.run(RunPageEffect.make({ effect: openWorkingDirectoryEffect(dataOf($.model).resolvedWorkingDirectory) })),
		PickedPaletteAction: ($, { id }) => {
			const { taskId } = $.props
			const data = dataOf($.model)
			const run = (effect: Effect.Effect<void>) => $.run(RunPageEffect.make({ effect }))
			switch (id) {
				case 'toggle-terminal':
					return run(
						toggleTerminalFromPaletteEffect({
							taskId,
							resolvedWorkingDirectory: data.resolvedWorkingDirectory,
						}),
					)
				case 'open-working-directory-in-editor':
					return run(openWorkingDirectoryEffect(data.resolvedWorkingDirectory))
				case 'archive-task':
					return run(archiveTask({ task: data.task, sessions: data.sessions }))
				case 'copy-task-url':
					return run(copyTaskDeepLinkEffect(taskId))
				case 'create-session-in-task':
					return run(createSession(taskId))
				case 'rename-task':
					return $.evolve({ summaryCommand: nextSummaryCommand($.model, 'startEditName') })
				case 'edit-working-directory':
					return $.evolve({ summaryCommand: nextSummaryCommand($.model, 'startEditDirectory') })
				default:
					return $.model
			}
		},
		ReceivedBodyEvent: ($, { event }) => {
			const { taskId, from } = $.props
			const { model } = $
			const data = dataOf(model)
			const { rightSidebarMode } = panelOf(model)
			const { sidebar } = model
			const viewer = useArtifactViewerStore.getState()
			const run = (effect: Effect.Effect<void>) => $.run(RunPageEffect.make({ effect }))
			return BodyEvents.match(event, {
				RequestedCreateSession: () => run(createSession(taskId)),
				RequestedFocusWorkspace: () => run(focusWorkspace({ taskId, sidebar })),
				RequestedToggleTerminal: () => run(toggleTerminalOf(taskId, data)),
				RequestedCloseTerminal: () => run(setTerminalOpenEffect(taskId, false)),
				RequestedOpenTerminal: () => run(setTerminalOpenEffect(taskId, true)),
				RequestedChangeEditing: ({ sessionId }) => $.evolve({ editingSessionId: sessionId }),
				RequestedActivateSession: ({ session }) => run(activateSession(session, from)),
				RequestedActivateDraft: ({ session }) => run(activateDraft(session, taskId)),
				RequestedSaveTitle: ({ sessionId, title }) =>
					$.evolve({ editingSessionId: null }).run(
						RunPageEffect.make({ effect: saveSessionTitle(model.user, taskId, sessionId, title) }),
					),
				RequestedArchiveSession: ({ session }) => run(archiveSession(model.user, data.sessions, session)),
				RequestedToggleBypass: ({ session }) => run(toggleBypassPermissions(model.user, taskId, session)),
				RequestedUnarchiveTask: () => run(archiveTask({ task: data.task, sessions: data.sessions })),
				RequestedToggleRightSidebar: () =>
					run(
						Effect.sync(() => {
							sidebar.expand(rightSidebarMode)
						}),
					),
				RequestedChangeSidebarTab: ({ tab }) =>
					$.evolve({ hasUserChosenSidebarTab: true }).run(
						RunPageEffect.make({
							effect: changeSidebarTab({
								taskId,
								nextTab: tab,
								selectedArtifactId: model.viewer.selectedArtifactId,
								sidebar,
							}),
						}),
					),
				RequestedOpenArtifact: ({ artifactId }) => run(selectArtifact({ taskId, artifactId, sidebar })),
				RequestedCloseArtifactPanel: () => run(closeArtifactPanel({ taskId, sidebar })),
				RequestedCollapseSidebar: () =>
					run(
						Effect.sync(() => {
							sidebar.collapse()
						}),
					),
				RequestedExpandSidebar: () =>
					run(
						Effect.sync(() => {
							sidebar.expand(rightSidebarMode)
						}),
					),
				RequestedExpandSidebarPanel: () =>
					run(
						Effect.sync(() => {
							model.sidebarHandle.expand()
						}),
					),
				RequestedClearPendingScroll: () => $.evolve({ pendingScrollCommentId: null }),
				RequestedViewMode: ({ mode }) =>
					run(
						Effect.sync(() => {
							viewer.setViewMode(mode)
						}),
					),
				RequestedCloseFullscreen: () => run(closeViewerFullscreen),
				RequestedSetFullscreenModalOpen: ({ open }) =>
					run(
						Effect.sync(() => {
							viewer.setFullscreenModalOpen(open)
						}),
					),
				RequestedApplyArtifactDeepLink: ({ artifactId, commentId, fullscreen }) =>
					$.evolve({ pendingScrollCommentId: commentId ?? model.pendingScrollCommentId }).run(
						RunPageEffect.make({
							effect: applyDeepLinkArtifact({ taskId, artifactId, fullscreen, sidebar }),
						}),
					),
				ResizedSidebar: ({ asPercentage, collapsed }) =>
					run(
						Effect.sync(() => {
							model.sidebarCollapsed.current = collapsed
							sidebar.handleResize(asPercentage, rightSidebarMode)
						}),
					),
				HandledPanelCommand: ({ token }) =>
					$.evolve({ panelCommands: (queue) => settlePanelCommand(queue, token) }),
				ChangedSummaryEditing: ({ isEditing }) => $.evolve({ summaryEditing: isEditing }),
			})
		},
	},
	subscriptions: ({ props, model }) => {
		const { taskId } = props
		const data = dataOf(model)
		const task = data.task
		const selectedArtifact = selectedArtifactOf(model)
		const selectedArtifactId = model.viewer.selectedArtifactId
		const selectedArtifactDeleted = selectedArtifact?.is_deleted === true
		const palette = paletteOf(model, props)
		const paletteSubscriptions = palette
			.filter((entry) => entry.action.enabled !== false)
			.map(({ action, icon }) =>
				Subscription.make(
					`palette:${action.id}`,
					[action.id, action.label, JSON.stringify(action.shortcut ?? null)],
					([id]) =>
						commandPaletteSelectionStream(
							{
								id: action.id,
								label: action.label,
								shortcut: action.shortcut,
								icon: props.paletteIcon?.(icon),
							},
							() => Msg.PickedPaletteAction({ id }),
						),
				),
			)
		return [
			Subscription.make('outbox', outboxStream(model.outbox)),
			Subscription.make('task', [taskId], ([id]) =>
				taskDetailTaskStream(id).pipe(Stream.map((read) => Msg.ChangedTask({ read }))),
			),
			Subscription.make('sessions', [taskId], ([id]) =>
				taskDetailSessionsStream(id).pipe(Stream.map((read) => Msg.ChangedSessions({ read }))),
			),
			Subscription.make(
				'sync-auth-ready',
				syncAuthReadyStream().pipe(Stream.map((ready) => Msg.ChangedSyncAuthReady({ ready }))),
			),
			Subscription.make(
				'user-id',
				bridgeStream(AuthBridge).pipe(
					Stream.map(({ user }) => user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Msg.ChangedUserId({ userId })),
				),
			),
			Subscription.make('org-acls', [taskId], ([id]) =>
				taskDetailOrgAclsStream(id).pipe(Stream.map((read) => Msg.ChangedOrgAcls({ read }))),
			),
			Subscription.make('user-acls', [taskId, model.userId], ([id, userId]) =>
				taskDetailUserAclsStream(id, userId ?? undefined).pipe(
					Stream.map((read) => Msg.ChangedUserAcls({ read })),
				),
			),
			Subscription.make('user-settings', [task?.id ?? null, model.userId], ([id, userId]) =>
				taskUserSettingsStream(id ?? undefined, userId ?? undefined).pipe(
					Stream.map((read) => Msg.ChangedUserSettings({ read })),
				),
			),
			Subscription.make('workspace-setup', [taskId], ([id]) =>
				taskWorkspaceSetupSourceStream(id).pipe(Stream.map((source) => Msg.ChangedWorkspaceSetup({ source }))),
			),
			Subscription.make(
				'unread',
				zustandStream(useUnreadStore, (state) => state.unreadSessionIds).pipe(
					Stream.map((ids) => Msg.ChangedUnread({ ids })),
				),
			),
			Subscription.make('user-info', userInfoStream().pipe(Stream.map((user) => Msg.ChangedUserInfo({ user })))),
			Subscription.make(
				'has-focused-session',
				hasFocusedSessionStream().pipe(Stream.map((hasFocus) => Msg.ChangedHasFocusedSession({ hasFocus }))),
			),
			Subscription.make(
				'sessions-keys-enabled',
				taskSessionsKeysEnabledStream().pipe(
					Stream.map((enabled) => Msg.ChangedSessionsKeysEnabled({ enabled })),
				),
			),
			Subscription.make('terminal-open', [taskId], ([id]) =>
				terminalOpenStream(id).pipe(Stream.map((open) => Msg.ChangedTerminalOpen({ open }))),
			),
			Subscription.make('artifacts', [taskId], ([id]) =>
				taskArtifactsStream(id).pipe(Stream.map((artifacts) => Msg.ChangedArtifacts({ artifacts }))),
			),
			Subscription.make('deleted-artifacts', [taskId], ([id]) =>
				deletedTaskArtifactsStream(id).pipe(
					Stream.map((artifacts) => Msg.ChangedDeletedArtifacts({ artifacts })),
				),
			),
			Subscription.make('artifacts-prefetch', [taskId], ([id]) => taskArtifactsPrefetchStream(id)),
			Subscription.make('artifact-download-urls', [taskId], ([id]) => artifactDownloadUrlsStream(id)),
			Subscription.make('stored-sidebar-tab', [taskId], ([id]) =>
				storedSidebarTabStream(id).pipe(Stream.map((tab) => Msg.ChangedStoredSidebarTab({ tab }))),
			),
			Subscription.make('saved-artifact-id', [taskId], ([id]) =>
				storedSavedArtifactIdStream(id).pipe(
					Stream.map((artifactId) => Msg.ChangedSavedArtifactId({ artifactId })),
				),
			),
			Subscription.make(
				'artifact-viewer',
				artifactViewerStream.pipe(Stream.map((viewer) => Msg.ChangedViewer({ viewer }))),
			),
			Subscription.make(
				'right-sidebar-sizes',
				rightSidebarSizesStream.pipe(Stream.map((sizes) => Msg.ChangedSidebarSizes({ sizes }))),
			),
			Subscription.make('selected-artifact', [selectedArtifactId], ([id]) =>
				artifactContentStream(id).pipe(Stream.map((read) => Msg.ChangedSelectedArtifact({ read }))),
			),
			Subscription.make(
				'selected-artifact-image-url',
				[
					selectedArtifactId,
					selectedArtifact?.id ?? null,
					selectedArtifact?.last_updated_at?.toString() ?? null,
					selectedArtifact?.storage_type ?? null,
				],
				([id, artifactId, lastUpdatedAt, storageType]) =>
					selectedArtifactImageUrlStream({
						selectedArtifactId: id,
						artifactId,
						lastUpdatedAt,
						storageType,
					}).pipe(Stream.map((url) => Msg.ChangedSelectedArtifactImageUrl({ url }))),
			),
			Subscription.make(
				'hover-card-active',
				zustandStream(useHoverCardStore, (state) => state.activeGutterInfo !== null).pipe(
					Stream.map((active) => Msg.ChangedHoverCardActive({ active })),
				),
			),
			Subscription.make(
				'archive-binding',
				archiveBindingStream().pipe(Stream.map((binding) => Msg.ChangedArchiveBinding({ binding }))),
			),
			Subscription.make(
				'keybinding-displays',
				keybindingDisplaysStream().pipe(Stream.map((displays) => Msg.ChangedKeybindingDisplays({ displays }))),
			),
			Subscription.make(
				'diff-fullscreen-open',
				zustandStream(useTaskDiffReviewStore, (state) => state.fullscreenDialogOpen).pipe(
					Stream.map((open) => Msg.ChangedDiffFullscreenOpen({ open })),
				),
			),
			Subscription.make(
				'task-detail-hotkeys',
				[
					taskId,
					props.from ?? null,
					data.canEditTask,
					data.canCreateSession,
					model.editingSessionId,
					model.hasFocusedSession,
					model.hasActiveCommentHoverCard,
					model.viewer.isFullscreen,
					selectedArtifactId,
					selectedArtifactDeleted,
					model.archiveBinding,
					model.summaryEditing,
				],
				([
					id,
					,
					canEditTask,
					canCreateSession,
					editingSessionId,
					hasFocusedSession,
					hasActiveCommentHoverCard,
					isFullscreen,
					artifactId,
					artifactDeleted,
					archiveBinding,
					summaryEditing,
				]) =>
					taskDetailHotkeyStream({
						taskId: id,
						canEditTask,
						canCreateSession,
						editingSessionId,
						hasFocusedSession,
						hasActiveCommentHoverCard,
						isFullscreen,
						selectedArtifactId: artifactId,
						selectedArtifactDeleted: artifactDeleted,
						archiveBinding,
						isTaskSummaryEditing: () => summaryEditing,
					}).pipe(Stream.map((press) => Msg.PressedTaskDetailKey({ press }))),
			),
			model.sessionsKeysEnabled &&
				Subscription.make(
					'task-sessions-hotkeys',
					[model.hasFocusedSession, model.archiveBinding],
					([hasFocus, archiveBinding]) =>
						taskSessionsHotkeyStream({ hasFocus, archiveBinding }).pipe(
							Stream.map((press) => Msg.PressedSessionsKey({ press })),
						),
				),
			Subscription.make(
				'artifact-panel-hotkeys',
				[model.editingSessionId, selectedArtifactId, selectedArtifactDeleted],
				([editingSessionId, artifactId, artifactDeleted]) =>
					artifactPanelHotkeyStream({
						editingSessionId,
						selectedArtifactId: artifactId,
						selectedArtifactDeleted: artifactDeleted,
					}).pipe(Stream.map((press) => Msg.PressedArtifactKey({ press }))),
			),
			!!task &&
				data.canEditTask &&
				Subscription.make(
					'terminal-hotkey',
					terminalToggleHotkeyStream().pipe(Stream.map(() => Msg.PressedToggleTerminal())),
				),
			isDesktop() &&
				!!data.resolvedWorkingDirectory &&
				Subscription.make(
					'open-editor-hotkey',
					openEditorHotkeyStream().pipe(Stream.map(() => Msg.PressedOpenEditor())),
				),
			...paletteSubscriptions,
		]
	},
	view: (h, model) => {
		const { taskId, from } = h.props
		const data = dataOf(model)
		const task = data.task
		if (!task && (data.isTaskLoading || !data.isTaskReady)) {
			return TaskDetailLoading(h)
		}
		if (!task) {
			return TaskDetailNotFound(h)
		}
		const { canEditTask, resolvedWorkingDirectory } = data
		const panel = panelOf(model)
		const selectedArtifact = selectedArtifactOf(model)
		const page: PageView = {
			taskId,
			from,
			task,
			data,
			sessions: data.sessions,
			canEditTask,
			canShowTerminalPanel: isDesktop() && canEditTask && !!resolvedWorkingDirectory,
			resolvedWorkingDirectory,
			isTerminalOpen: model.isTerminalOpen,
			editingSessionId: model.editingSessionId,
			summaryCommand: model.summaryCommand,
			keybindingDisplays: model.keybindingDisplays,
			sidebarArtifacts: panel.sidebarArtifacts,
			deletedArtifacts: model.deletedArtifacts,
			sidebarTab: panel.sidebarTab,
			rightSidebarMode: panel.rightSidebarMode,
			hasUserChosenSidebarTab: model.hasUserChosenSidebarTab,
			selectedArtifactId: model.viewer.selectedArtifactId,
			selectedArtifact,
			selectedArtifactImageUrl: model.selectedArtifactImageUrl,
			viewMode: effectiveViewModeOf(selectedArtifact?.file_name, model.viewer.viewMode),
			isFullscreen: model.viewer.isFullscreen,
			isFullscreenModalOpen: model.viewer.isFullscreenModalOpen,
			isSidebarCollapsed: model.sizes.currentSizePercent === 0,
			isSidebarCollapsedNow: () => model.sidebarCollapsed.current,
			pendingScrollCommentId: model.pendingScrollCommentId,
			searchArtifactId: h.props.searchArtifactId,
			searchCommentId: h.props.searchCommentId,
			searchFullscreen: h.props.searchFullscreen,
			defaultLayout: model.defaultLayout,
			panelCommand: model.panelCommands.pending[0],
			diffFullscreenOpen: model.diffFullscreenOpen,
		}
		return TaskDiffScope(h, {
			key: taskId,
			props: { taskId },
			slots: {
				loading: TaskDetailLoading(h),
				missing: TaskDetailNotFound(h),
				children: [
					h.props.searchFocus === 'workspace' &&
						WorkspaceFocusRequest(h, {
							key: 'workspace-focus-request',
							props: { taskId },
							onEmit: {
								RequestedFocus: () =>
									Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedFocusWorkspace() }),
							},
						}),
					TaskReviewHost(h, {
						key: taskId,
						props: {
							taskId,
							searchDiff: h.props.searchDiff,
							workingDir: resolvedWorkingDirectory,
							workspaceBaseDir: task.workspace_state?.workspaceBaseDirectory,
						},
						slots: {
							children: TaskDetailBody(h, {
								props: { page },
								onEmit: bodyEmit,
							}),
						},
					}),
				],
			},
		})
	},
})

const bodyEmit = {
	RequestedCreateSession: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedCreateSession() }),
	RequestedFocusWorkspace: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedFocusWorkspace() }),
	RequestedToggleTerminal: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedToggleTerminal() }),
	RequestedCloseTerminal: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedCloseTerminal() }),
	RequestedOpenTerminal: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedOpenTerminal() }),
	RequestedChangeEditing: ({ sessionId }: { sessionId: string | null }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedChangeEditing({ sessionId }) }),
	RequestedActivateSession: ({ session }: { session: TableSession }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedActivateSession({ session }) }),
	RequestedActivateDraft: ({ session }: { session: TableSession }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedActivateDraft({ session }) }),
	RequestedSaveTitle: ({ sessionId, title }: { sessionId: string; title: string }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedSaveTitle({ sessionId, title }) }),
	RequestedArchiveSession: ({ session }: { session: TableSession }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedArchiveSession({ session }) }),
	RequestedToggleBypass: ({ session }: { session: TableSession }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedToggleBypass({ session }) }),
	RequestedUnarchiveTask: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedUnarchiveTask() }),
	RequestedToggleRightSidebar: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedToggleRightSidebar() }),
	RequestedChangeSidebarTab: ({ tab }: { tab: SidebarTab }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedChangeSidebarTab({ tab }) }),
	RequestedOpenArtifact: ({ artifactId }: { artifactId: string }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedOpenArtifact({ artifactId }) }),
	RequestedCloseArtifactPanel: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedCloseArtifactPanel() }),
	RequestedCollapseSidebar: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedCollapseSidebar() }),
	RequestedExpandSidebar: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedExpandSidebar() }),
	RequestedExpandSidebarPanel: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedExpandSidebarPanel() }),
	RequestedClearPendingScroll: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedClearPendingScroll() }),
	RequestedViewMode: ({ mode }: { mode: ArtifactViewMode }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedViewMode({ mode }) }),
	RequestedCloseFullscreen: () => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedCloseFullscreen() }),
	RequestedSetFullscreenModalOpen: ({ open }: { open: boolean }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedSetFullscreenModalOpen({ open }) }),
	RequestedApplyArtifactDeepLink: (input: {
		artifactId: string
		commentId?: string | undefined
		fullscreen?: boolean | undefined
	}) => Msg.ReceivedBodyEvent({ event: BodyEvents.RequestedApplyArtifactDeepLink(input) }),
	ResizedSidebar: ({ asPercentage, collapsed }: { asPercentage: number; collapsed: boolean }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.ResizedSidebar({ asPercentage, collapsed }) }),
	HandledPanelCommand: ({ token }: { token: string }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.HandledPanelCommand({ token }) }),
	ChangedSummaryEditing: ({ isEditing }: { isEditing: boolean }) =>
		Msg.ReceivedBodyEvent({ event: BodyEvents.ChangedSummaryEditing({ isEditing }) }),
}

// -- Update steps ----------------------------------------------------------------------------------------------------------

const toggleTerminalOf = (taskId: string, data: ReturnType<typeof taskDetailDataOf>) =>
	toggleTerminalEffect({
		taskId,
		resolvedWorkingDirectory: data.resolvedWorkingDirectory,
		isTaskOwner: data.isTaskOwner,
		hasUserSettings: data.hasUserSettings,
	})

const closeViewerFullscreen = Effect.sync(() => {
	useArtifactViewerStore.getState().closeFullscreen()
})
