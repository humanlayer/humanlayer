import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from '@humanlayer/ui/artifact-viewer-v2'
import type { CodeViewStackHandle } from '@humanlayer/ui/components/diff-review/code-view-stack.ui'
import {
	type CodeViewStackAction,
	CodeViewStackCommand,
	CodeViewStackEvents,
} from '@humanlayer/ui/components/diff-review/code-view-stack.ui'
import {
	DiffCommentPanelCard,
	DiffCommentPanelCardEvents,
} from '@humanlayer/ui/components/diff-review/diff-comment-panel-card.ui'
import { DiffCommentsPanel } from '@humanlayer/ui/components/diff-review/diff-comments-panel.ui'
import { DiffHeaderBar, DiffHeaderBarEvents } from '@humanlayer/ui/components/diff-review/diff-header-bar.ui'
import {
	DiffFileTree,
	type DiffFileTreeAction,
	DiffFileTreeCommand,
} from '@humanlayer/ui/components/diff-review/DiffFileTree.ui'
import {
	DiffStyleProvider,
	DiffStyleProviderEvents,
	diffStyleOf,
} from '@humanlayer/ui/components/diff-style-provider.ui'
import {
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { extractDiffCommentExcerpts } from '@humanlayer/ui/lib/diff-review/diff-comment-excerpt'
import type { ProjectedDiffThread } from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { taskDiffDisplayPath } from '@humanlayer/ui/lib/diff-review/task-diff-display-path'
import { Data, Effect, Match, Predicate, Queue, Schema, Stream } from 'effect'

import { deliveryModeStream, setDeliveryMode } from '@/components/comment-delivery/useDeliveryPreference.ui'
import type { DiffFeedbackDeliveryTarget } from '@/components/diffs/delivery/use-diff-feedback-delivery.ui'
import {
	beginDiffCommentResolution,
	beginDiffFeedbackDelivery,
	type DiffFeedbackDeliveryOutcome,
	type DiffFeedbackDeliveryProgress,
	deliverDiffFeedback,
	diffFeedbackDeliveryCapabilityStream,
	diffFeedbackDeliveryViewOf,
	diffFeedbackHotkeyStream,
	idleDiffFeedbackDelivery,
	openDiffThreadsOf,
	resolveSentDiffComments,
	settleDiffFeedbackDelivery,
	TASK_DIFF_CAPABILITY,
} from '@/components/diffs/delivery/use-diff-feedback-delivery.ui'
import { WiredOpenPullRequestBar } from '@/components/diffs/WiredOpenPullRequestBar.ui'
import { WiredTaskDiffCodeViewStack } from '@/components/diffs/WiredTaskDiffCodeViewStack.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import {
	createDiffCommentWrite,
	editDiffCommentWrite,
	removeDiffCommentWrite,
	replyDiffCommentWrite,
	resolveDiffCommentWrite,
} from '@/hooks/diffs/useDiffCommentActions.ui'
import { fittedDiffStyle, MeasureDiffPane } from '@/hooks/diffs/useFittedDiffStyle.ui'
import {
	createFullscreenPanes,
	focusFullscreenPane,
	type FullscreenDiffPane,
	fullscreenCommentsStep,
	fullscreenPaneFocusPlan,
	fullscreenPaneHotkeyStream,
	fullscreenPaneMove,
	FullscreenPaneRequest,
	type FullscreenPanes,
	fullscreenTreeAction,
	stepFullscreenComments,
	TrackFullscreenPane,
} from '@/hooks/diffs/useFullscreenDiffPaneNavigation.ui'
import { getTaskDiffAnchorComparison, withOmittedReasons } from '@/hooks/diffs/useTaskDiffComparisons.ui'
import type { TaskDiffDeepLinkTarget } from '@/hooks/diffs/useTaskDiffDeepLinkTarget'
import {
	revealTaskDiffFileEffect,
	seedTaskDiffFileOrderEffect,
	setTaskDiffFileSortEffect,
	setTaskDiffHideReviewedEffect,
	taskDiffFileVisibility,
	taskDiffReviewedEntriesStream,
	taskDiffSelectedFileStream,
} from '@/hooks/diffs/useTaskDiffFileVisibility.ui'
import {
	applyTaskDiffDeepLinkTarget,
	changeTaskDiffPointerRange,
	changeTaskDiffReviewed,
	createTaskDiffNavigationRefs,
	movePointerOverTaskDiff,
	navigateToTaskDiffFile,
	navigateToTaskDiffThread,
	runTaskDiffReviewRequest,
	setTaskDiffCodeViewHandle,
	takeTaskDiffPointerOwnership,
	targetTaskDiffWithPointer,
	type TaskDiffNavigationInput,
	type TaskDiffNavigationRefs,
	taskDiffNavigationIndex,
	taskDiffReviewControllerState,
	taskDiffReviewHotkeyStream,
	TaskDiffReviewRequest,
} from '@/hooks/diffs/useTaskDiffNavigationController.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskDiffFocusStore } from '@/hooks/stores/taskDiffFocusStore'
import type { TaskDiffReviewMark } from '@/hooks/stores/taskDiffReviewMarksStore'
import { useTaskDiffReviewMarksStore } from '@/hooks/stores/taskDiffReviewMarksStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { TaskDiffVisibilityStoreSchema, taskDiffVisibilityStream } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { hasMacWindowControls, hasTauriChrome, MAC_WINDOW_CONTROLS_INSET_CLASS } from '@/lib/tauri-chrome'
import { copySessionDeepLink, copyTaskDeepLink, type DiffShareSearch } from '@/utils/sharing-links'

import { registerTaskDiffFileNavigator } from './task-diff-navigation-registry'

export type ReviewBody = 'update-required' | 'all-reviewed' | 'selection-unavailable' | 'stack'

export function getReviewBody(state: {
	updateRequired: boolean
	hasFiles: boolean
	hasVisibleFiles: boolean
	hasSelectedFile: boolean
	hasMissingFiles: boolean
}): ReviewBody {
	if (state.updateRequired) return 'update-required'
	if (state.hasFiles && !state.hasVisibleFiles && !state.hasMissingFiles) return 'all-reviewed'
	if (!state.hasSelectedFile && !state.hasMissingFiles) return 'selection-unavailable'
	return 'stack'
}

// The port of `TaskDiffReviewWorkspace`: owns the interaction between the optional file tree and the mounted diff pane.
// Draw it as `TaskDiffReviewWorkspace(h, { props: { model, visibilityStore, isFullscreen?, showFileTree?, deliveryTarget? }, onEmit: { RequestedClose, RequestedToggleFullscreen } })`.
//   - `visibilityStore` is what `useTaskDiffVisibilityStoreApi()` returned: read it from the nearest `TaskDiffVisibilityStoreProvider`
//     (`reads: { visibility: ... }`, `h.reads.visibility`) and pass it in, as `TaskDiffChangesContent` takes it.
//   - The shared diff style (`useDiffStyle()`) is read from the nearest `DiffStyleProvider` (an optional read: `unified` without one), and a change
//     of it is sent to that provider, which asks its owner through `RequestedDiffStyle`. Fullscreen uses the settings store's own style.
//   - The fullscreen layout keeps its sizes in `react-resizable-panels:diff-fullscreen-review` (the library's own storage key and format).
// Not reproduced: React drew the session's bulk send control (`DiffFeedbackDelivery`) through a portal into the composer's tray slot. A port
// cannot portal into another tree, so it is not drawn here: the header bar still carries the delivery controls and Alt+C still delivers.

const DiffStyleSchema = Schema.Literals(['unified', 'split'])
const DeliveryModeSchema = Schema.Literals(['send', 'send-and-resolve'])
const FileSortSchema = Schema.Literals(['path', 'recent'])
const PaneSchema = Schema.Literals(['tree', 'editor', 'comments'])
const FilterSchema = Schema.Literals(['unresolved', 'all'])
const PlacementSchema = Schema.Literals(['sidebar', 'primary'])
const LayoutSchema = Schema.Record(Schema.String, Schema.Number)

export const TaskDiffReviewWorkspaceProps = Schema.Struct({
	model: opaque<TaskDiffReviewModel>(),
	/** The store `TaskDiffVisibilityStoreProvider` made for the task. */
	visibilityStore: TaskDiffVisibilityStoreSchema,
	isFullscreen: Schema.optional(Schema.Boolean),
	showFileTree: Schema.optional(Schema.Boolean),
	/** Default: the task page's target. */
	deliveryTarget: Schema.optional(opaque<DiffFeedbackDeliveryTarget>()),
})

// `onClose()` and `onFullscreenToggle()`.
export const TaskDiffReviewWorkspaceEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	RequestedToggleFullscreen: {},
})

const WorkspaceMessage = UiSchema.TaggedEnum({
	ChangedFullscreenDiffStyle: { style: DiffStyleSchema },
	ChangedReviewedEntries: { entries: opaque<Readonly<Record<string, TaskDiffReviewMark>> | undefined>() },
	ChangedSelectedFile: { fileId: Schema.NullOr(Schema.String) },
	ChangedHideReviewed: { hideReviewed: Schema.Boolean },
	ChangedFileSort: { fileSort: FileSortSchema },
	ChangedRevealedFileId: { fileId: Schema.NullOr(Schema.String) },
	ChangedDismissedDeepLinkFileId: { fileId: Schema.NullOr(Schema.String) },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedDeliveryMode: { mode: DeliveryModeSchema },
	ChangedDeliveryCapability: { capability: opaque<ArtifactDeliveryCapability>() },
	MeasuredPane: { splitFits: Schema.Boolean },
	StartedCodeView: {},
	IssuedStackAction: { action: opaque<CodeViewStackAction>() },
	RequestedNavigateToFile: { fileId: Schema.String },
	PressedReviewKey: { request: TaskDiffReviewRequest },
	PressedPaneKey: { request: FullscreenPaneRequest },
	PressedDeliveryKey: {},
	ReportedHeaderEvent: { event: DiffHeaderBarEvents },
	ReportedStackEvent: { event: CodeViewStackEvents },
	ReportedPanelCardEvent: { thread: opaque<ProjectedDiffThread>(), event: DiffCommentPanelCardEvents },
	PickedCommentsFilter: { filter: FilterSchema },
	ClosedCommentsPanel: {},
	PickedTreeFile: { path: Schema.String },
	OpenedTreeFocusedFile: {},
	OwnedPane: { pane: PaneSchema },
	SettledLayout: { layout: LayoutSchema },
	SettledDelivery: { outcome: opaque<DiffFeedbackDeliveryOutcome>() },
	HandledStackCommand: { id: Schema.Number, handled: Schema.Boolean },
})
type Message = typeof WorkspaceMessage.Type
type Events = typeof TaskDiffReviewWorkspaceEvents.Type

/* ------------------------------------------------------------------------------------------------ */
/* What the hooks kept in refs and memos                                                             */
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
		cached.deps.every((dep, i) => Object.is(dep, deps[i]))
	) {
		return cached.value
	}
	const value = compute()
	slot.current = { deps, value }
	return value
}

type Visibility = ReturnType<typeof taskDiffFileVisibility>
type NavigationIndex = ReturnType<typeof taskDiffNavigationIndex>
type StackFiles = ReturnType<typeof withOmittedReasons<Visibility['visibleFiles'][number]>>
type Excerpts = ReturnType<typeof extractDiffCommentExcerpts>

// The listener of the diff stack's facade handle: what the stack's `ref` was, a parent that cannot call it.
interface StackChannel {
	listener: ((action: CodeViewStackAction) => void) | null
}

interface Internals {
	readonly nav: TaskDiffNavigationRefs
	readonly panes: FullscreenPanes
	readonly stack: StackChannel
	readonly visibility: Memo<Visibility>
	readonly navigationIndex: Memo<NavigationIndex>
	readonly stackFiles: Memo<StackFiles>
	readonly openThreads: Memo<ProjectedDiffThread[]>
	readonly excerpts: Memo<Excerpts | null>
}

const createInternals = (): Internals => ({
	nav: createTaskDiffNavigationRefs(),
	panes: createFullscreenPanes(),
	stack: { listener: null },
	visibility: newMemo(),
	navigationIndex: newMemo(),
	stackFiles: newMemo(),
	openThreads: newMemo(),
	excerpts: newMemo(),
})

const StackAction = Data.taggedEnum<CodeViewStackAction>()

// `CodeViewStackHandle` as the controller calls it, each call a request the stack takes as its `command` prop.
// `dismissCommentComposer` is asked for through a command of its own whose answer comes back as `HandledStackCommand`, so here it is "nothing to dismiss".
const stackHandleOf = (channel: StackChannel): CodeViewStackHandle => {
	const send = (action: CodeViewStackAction): void => {
		channel.listener?.(action)
	}
	return {
		scrollTo: (target, direction) => send(StackAction.scrollTo({ target, direction })),
		focusComment: ({ rootCommentId, scrollTarget }) =>
			send(StackAction.focusComment({ rootCommentId, scrollTarget })),
		setSelectedLines: (selection) => send(StackAction.setSelectedLines({ selection })),
		clearSelectedLines: () => send(StackAction.clearSelectedLines()),
		openCommentComposer: () => {
			send(StackAction.openCommentComposer())
			return true
		},
		dismissCommentComposer: () => false,
	}
}

/* ------------------------------------------------------------------------------------------------ */
/* Plain pieces                                                                                      */
/* ------------------------------------------------------------------------------------------------ */

const TASK_TARGET: DiffFeedbackDeliveryTarget = { kind: 'task' }

// The key `useDefaultLayout({ id })` stores under, in the library's format: the layout record itself.
const LAYOUT_STORAGE_KEY = 'react-resizable-panels:diff-fullscreen-review'

const isLayout = (value: unknown): value is typeof LayoutSchema.Type =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	Object.values(value).every((size) => typeof size === 'number')

// `useDefaultLayout`'s read of the current layout; null when none was stored or it is not one.
export const readStoredLayout = (): typeof LayoutSchema.Type | null => {
	try {
		const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY)
		if (raw === null) {
			return null
		}
		const parsed: unknown = JSON.parse(raw)
		return isLayout(parsed) ? parsed : null
	} catch {
		return null
	}
}

const writeStoredLayout = (layout: typeof LayoutSchema.Type): void => {
	try {
		window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout))
	} catch (error) {
		console.error(error)
	}
}

export const requestedFileIdOf = (target: TaskDiffDeepLinkTarget | null): string | null => {
	if (target?.status === 'ready' || target?.status === 'missing-file') {
		return target.fileId
	}
	return target?.requestedFileId ?? null
}

const hotkeyScopeOf = (isFullscreen: boolean, target: DiffFeedbackDeliveryTarget): HotkeyScope => {
	if (isFullscreen) {
		return HOTKEY_SCOPES.DIFF_FULLSCREEN
	}
	return target.kind === 'session' ? HOTKEY_SCOPES.SESSION_DIFF_REVIEW : HOTKEY_SCOPES.TASK_DETAIL
}

const INITIAL_USER_INFO: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

/* ------------------------------------------------------------------------------------------------ */
/* Model and Commands                                                                                */
/* ------------------------------------------------------------------------------------------------ */

const WorkspaceModel = Schema.Struct({
	internals: opaque<Internals>(),
	fullscreenDiffStyle: DiffStyleSchema,
	reviewedEntries: opaque<Readonly<Record<string, TaskDiffReviewMark>> | undefined>(),
	selectedFileId: Schema.NullOr(Schema.String),
	hideReviewed: Schema.Boolean,
	fileSort: FileSortSchema,
	revealedFileId: Schema.NullOr(Schema.String),
	dismissedDeepLinkFileId: Schema.NullOr(Schema.String),
	splitFits: Schema.Boolean,
	fullscreenPaneOwner: PaneSchema,
	// How many times the diff stack started, so the deep link is applied again to a stack that came back.
	codeViewStarts: Schema.Number,
	commentsPanelChoice: Schema.Boolean,
	commentsFilter: FilterSchema,
	userId: Schema.NullOr(Schema.String),
	userInfo: opaque<UserInfoState>(),
	deliveryMode: DeliveryModeSchema,
	deliveryCapability: opaque<ArtifactDeliveryCapability>(),
	delivery: opaque<DiffFeedbackDeliveryProgress>(),
	treeCommand: Schema.NullOr(DiffFileTreeCommand),
	stackCommand: Schema.NullOr(CodeViewStackCommand),
	// The id of the command that asked the stack to dismiss its composer, while its answer is awaited.
	pendingEscape: Schema.NullOr(Schema.Number),
	storedLayout: Schema.NullOr(LayoutSchema),
	// `useMountEffect` read the placement once, when the workspace mounted.
	registration: Schema.NullOr(Schema.Struct({ taskId: Schema.String, placement: PlacementSchema })),
})
type State = typeof WorkspaceModel.Type
type Props = typeof TaskDiffReviewWorkspaceProps.Type

// Work with nothing to report: store writes, clipboard, focus, and the model's own callbacks.
const RunWork = Command.make(
	'app/diffs/RunTaskDiffWorkspaceWork',
	{ args: { work: opaque<Effect.Effect<unknown>>() } },
	({ work }) => work.pipe(Effect.as(Component.noop)),
)

// A delivery, a copy or a batch resolution: it answers with what happened.
const SendDelivery = Command.make(
	'app/diffs/RunTaskDiffDelivery',
	{ args: { work: opaque<Effect.Effect<DiffFeedbackDeliveryOutcome>>() } },
	({ work }) => work.pipe(Effect.map((outcome) => WorkspaceMessage.SettledDelivery({ outcome }))),
)

const SaveLayout = Command.make(
	'app/diffs/SaveFullscreenReviewLayout',
	{ args: { layout: LayoutSchema } },
	({ layout }) => Effect.sync(() => writeStoredLayout(layout)).pipe(Effect.as(Component.noop)),
)

const run = (work: Effect.Effect<unknown>) => RunWork.make({ work })

/* ------------------------------------------------------------------------------------------------ */
/* Derived values, in the view and in update                                                         */
/* ------------------------------------------------------------------------------------------------ */

type SharedDiffStyle = Parameters<typeof diffStyleOf>[0]

const optionsOf = (props: Props) => ({
	isFullscreen: props.isFullscreen === true,
	showFileTree: props.showFileTree === true,
	deliveryTarget: props.deliveryTarget ?? TASK_TARGET,
})

const deriveOf = (props: Props, state: State, shared: SharedDiffStyle) => {
	const { model } = props
	const { isFullscreen, showFileTree, deliveryTarget } = optionsOf(props)
	const requestedFileId = requestedFileIdOf(model.deepLinkTarget)
	const { internals } = state
	const visibility = memoOf(
		internals.visibility,
		[
			model.files,
			state.reviewedEntries,
			state.selectedFileId,
			state.hideReviewed,
			state.fileSort,
			state.revealedFileId,
			state.dismissedDeepLinkFileId,
			requestedFileId,
		],
		() =>
			taskDiffFileVisibility({
				files: model.files,
				reviewedEntries: state.reviewedEntries,
				selectedFileId: state.selectedFileId,
				hideReviewed: state.hideReviewed,
				fileSort: state.fileSort,
				revealedFileId: state.revealedFileId,
				dismissedDeepLinkFileId: state.dismissedDeepLinkFileId,
				requestedFileId,
			}),
	)
	const preferredDiffStyle = isFullscreen ? state.fullscreenDiffStyle : diffStyleOf(shared)
	const diffStyle = fittedDiffStyle(preferredDiffStyle, state.splitFits)
	const openThreads = memoOf(internals.openThreads, [model.comments.threads], () =>
		openDiffThreadsOf(model.comments.threads),
	)
	const selectedFile = visibility.visibleFiles.find((file) => file.id === visibility.selectedVisibleFileId)
	const deepLinkStatus = model.deepLinkTarget?.status
	const showsStatusScreen = deepLinkStatus === 'missing-file' || deepLinkStatus === 'missing-comment'
	const reviewBody = getReviewBody({
		updateRequired: model.versions.protocol === 'update-required',
		hasFiles: visibility.files.rows.length > 0,
		hasVisibleFiles: visibility.visibleFiles.length > 0,
		hasSelectedFile: Boolean(selectedFile),
		hasMissingFiles: model.comments.missingFiles.length > 0,
	})
	return {
		isFullscreen,
		showFileTree,
		deliveryTarget,
		requestedFileId,
		visibility,
		diffStyle,
		openThreads,
		selectedFile,
		reviewBody,
		stackActive: !showsStatusScreen && reviewBody === 'stack',
		commentsPanelOpen: isFullscreen && state.commentsPanelChoice,
		navigationOptions: {
			isFullscreen,
			navigationEnabled: !isFullscreen || state.fullscreenPaneOwner === 'editor',
		},
	}
}
type Derived = ReturnType<typeof deriveOf>

// `useTaskDiffNavigationController`'s closure over the render it ran in.
const navigationInputOf = (props: Props, state: State, derived: Derived): TaskDiffNavigationInput => {
	const { model, visibilityStore } = props
	const { visibility, diffStyle } = derived
	return {
		refs: state.internals.nav,
		model,
		navigationIndex: memoOf(
			state.internals.navigationIndex,
			[visibility.visibleFiles, model.omittedFileIds, model.comparisons, model.collapsedIds, diffStyle],
			() => taskDiffNavigationIndex({ visibleFiles: visibility.visibleFiles, model, diffStyle }),
		),
		visibleFiles: visibility.visibleFiles,
		reviewedIds: visibility.reviewedIds,
		hideReviewed: visibility.hideReviewed,
		revealFile: (fileId) => revealTaskDiffFileEffect({ store: visibilityStore, taskId: model.taskId, fileId }),
		options: derived.navigationOptions,
	}
}

const diffPresentationOf = (props: Props, derived: Derived) =>
	derived.isFullscreen ? 'fullscreen' : (props.model.activePresentation ?? props.model.activePlacement ?? 'sidebar')

// `copyDiffLink(search)`: `void`, as a failed copy was not handled.
const copyDiffLinkWork = (props: Props, derived: Derived, search: DiffShareSearch): Effect.Effect<void> => {
	const target = { diffPresentation: diffPresentationOf(props, derived), ...search }
	const { deliveryTarget } = derived
	return Effect.tryPromise(() =>
		deliveryTarget.kind === 'session'
			? copySessionDeepLink(deliveryTarget.sessionId, target)
			: copyTaskDeepLink(props.model.taskId, target),
	).pipe(Effect.ignore)
}

const copyCommentLinkWork = (props: Props, derived: Derived, rootCommentId: string): Effect.Effect<void> => {
	const { model } = props
	const thread = model.comments.threads.find((candidate) => candidate.root.id === rootCommentId)
	if (!thread) {
		return Effect.void
	}
	const anchor = thread.root.anchor_json
	let fileId: string | undefined
	if ('fileId' in thread.placement) {
		fileId = thread.placement.fileId
	} else if (anchor) {
		fileId = `${model.taskId}:${anchor.repoId}:${anchor.path}`
	}
	return copyDiffLinkWork(props, derived, { diffFileId: fileId, diffCommentId: rootCommentId })
}

// The `useDiffFeedbackDelivery` execute: null while another operation is pending.
const deliveryPlanOf = (
	props: Props,
	state: State,
	derived: Derived,
	input: {
		readonly threads: readonly ProjectedDiffThread[]
		readonly mode: ArtifactDeliveryMode
		readonly forceCopy: boolean
	},
) => {
	const progress = beginDiffFeedbackDelivery(state.delivery)
	if (progress === null) {
		return null
	}
	return {
		progress,
		work: deliverDiffFeedback({
			taskId: props.model.taskId,
			target: derived.deliveryTarget,
			capability: state.deliveryCapability,
			threads: input.threads,
			mode: input.mode,
			forceCopy: input.forceCopy,
		}),
	}
}

type Context = Component.Update<
	State,
	Message,
	Events,
	Props,
	{},
	Message,
	{ readonly diffStyle: { readonly owner: typeof DiffStyleProvider; readonly optional: true } }
>

const deliverStep = (
	$: Context,
	derived: Derived,
	input: {
		readonly threads: readonly ProjectedDiffThread[]
		readonly mode: ArtifactDeliveryMode
		readonly forceCopy: boolean
	},
) => {
	const plan = deliveryPlanOf($.props, $.model, derived, input)
	if (plan === null) {
		return $.model
	}
	return $.evolve({ delivery: plan.progress }).run(SendDelivery.make({ work: plan.work }))
}

const deliverThreadStep = ($: Context, derived: Derived, rootCommentId: string, mode: ArtifactDeliveryMode) => {
	const thread = derived.openThreads.find((candidate) => candidate.root.id === rootCommentId)
	return thread === undefined ? $.model : deliverStep($, derived, { threads: [thread], mode, forceCopy: false })
}

const nextCommand = <A>(current: { readonly id: number } | null, action: A) => ({
	id: (current?.id ?? 0) + 1,
	action,
})

const FOCUS_FIRST: DiffFileTreeAction = 'focusFirst'
const DISMISS_COMPOSER: CodeViewStackAction = StackAction.dismissCommentComposer()

// The hook's `focusFullscreenEditor`: the editor owns the keys and takes the focus.
const focusEditorStep = ($: Context, choice: boolean) =>
	$.evolve({ commentsPanelChoice: choice, fullscreenPaneOwner: 'editor' }).run(
		run(focusFullscreenPane($.model.internals.panes, 'editor', false)),
	)

// The hook's `focusPane(next)`.
const focusPaneStep = ($: Context, derived: Derived, next: FullscreenDiffPane) => {
	const { panes } = $.model.internals
	const plan = fullscreenPaneFocusPlan(next, derived.commentsPanelOpen)
	return $.evolve({
		fullscreenPaneOwner: next,
		commentsPanelChoice: (choice) => choice || plan.openComments,
		treeCommand: (current) => (plan.focusTreeFirst ? nextCommand(current, FOCUS_FIRST) : current),
	}).run(run(focusFullscreenPane(panes, next, derived.commentsPanelOpen)))
}

const escapeStep = ($: Context, input: TaskDiffNavigationInput) => {
	const { options } = input
	const { handle } = $.model.internals.nav
	const fullscreenElsewhere = options?.isFullscreen === true && options.navigationEnabled === false
	if (fullscreenElsewhere || handle === null) {
		return $.run(run(runTaskDiffReviewRequest('escape', input)))
	}
	const command = nextCommand($.model.stackCommand, DISMISS_COMPOSER)
	return $.evolve({ stackCommand: command, pendingEscape: command.id })
}

const fileOf = (files: Visibility['visibleFiles'], fileId: string) => files.find((candidate) => candidate.id === fileId)

/* ------------------------------------------------------------------------------------------------ */
/* Subscriptions                                                                                     */
/* ------------------------------------------------------------------------------------------------ */

// The workspace's registration for `navigateMountedTaskDiffFile`: a file asked for becomes a message.
const holdNavigator = (registration: { readonly taskId: string; readonly placement: 'sidebar' | 'primary' }) =>
	Stream.callback<Message>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() =>
				registerTaskDiffFileNavigator(registration.taskId, registration.placement, {
					navigateToFile: (fileId) => {
						Queue.offerUnsafe(queue, WorkspaceMessage.RequestedNavigateToFile({ fileId }))
					},
				}),
			),
			(unregister) => Effect.sync(unregister),
		),
	)

// The stack's `ref`: the handle from the moment the stack is drawn until it is not, and the requests it takes.
const holdCodeView = (internals: Internals, model: TaskDiffReviewModel) =>
	Stream.callback<Message>((queue) =>
		Effect.acquireRelease(
			Effect.gen(function* () {
				internals.stack.listener = (action) => {
					Queue.offerUnsafe(queue, WorkspaceMessage.IssuedStackAction({ action }))
				}
				yield* setTaskDiffCodeViewHandle({ refs: internals.nav, model }, stackHandleOf(internals.stack))
				Queue.offerUnsafe(queue, WorkspaceMessage.StartedCodeView())
			}),
			() =>
				Effect.suspend(() => {
					internals.stack.listener = null
					return setTaskDiffCodeViewHandle({ refs: internals.nav, model }, null)
				}),
		),
	)

/* ------------------------------------------------------------------------------------------------ */
/* View                                                                                              */
/* ------------------------------------------------------------------------------------------------ */

const TaskDiffUpdateRequired = (h: Html.H<Message>) =>
	h.div
		.class(
			'flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-6 text-center text-sm text-muted-foreground',
		)
		.attr('role', 'status')
		.children(
			h.span.class('text-foreground').children('Update HumanLayer to see these changes'),
			h.span.children(
				"This task's host runs an older daemon. Update HumanLayer on that host and the diff appears here.",
			),
		)

const statusScreen = (h: Html.H<Message>, target: TaskDiffDeepLinkTarget | null) => {
	if (target?.status === 'missing-file') {
		const location = [target.repoId, target.path].filter(Boolean).join('/')
		return h.div
			.class('flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-sm text-muted-foreground')
			.attr('role', 'status')
			.children(
				h.span.children('Diff file unavailable'),
				location ? h.span.class('font-mono text-xs text-foreground').children(location) : null,
			)
	}
	if (target?.status === 'missing-comment') {
		return h.div
			.class('flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground')
			.attr('role', 'status')
			.children('Comment unavailable')
	}
	return null
}

interface PaneContext {
	readonly props: Props
	readonly state: State
	readonly derived: Derived
}

const reviewBodyOf = (h: Html.H<Message>, context: PaneContext) => {
	const { props, state, derived } = context
	const { model } = props
	const { visibility } = derived
	switch (derived.reviewBody) {
		case 'update-required':
			return TaskDiffUpdateRequired(h)
		case 'all-reviewed':
			return h.div
				.class('flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground')
				.attr('role', 'status')
				.children('All changed files have been reviewed.')
		case 'selection-unavailable':
			return h.div
				.class('flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground')
				.children('The selected diff is no longer available.')
		case 'stack': {
			const stackFiles = memoOf(state.internals.stackFiles, [model.omittedFileIds, visibility.visibleFiles], () =>
				withOmittedReasons(visibility.visibleFiles, model.omittedFileIds),
			)
			return WiredTaskDiffCodeViewStack(h, {
				props: {
					files: stackFiles,
					comparisons: model.comparisons,
					comments: model.comments,
					diffStyle: derived.diffStyle,
					reviewedIds: visibility.reviewedIds,
					collapsedIds: model.collapsedIds,
					isFullscreen: derived.isFullscreen,
					canOpenInEditor: model.openFileInEditor !== undefined,
					canCopyFileLink: true,
					canCopyFilePath: model.copyFilePath !== undefined,
					canCopyCommentLink: true,
					taskId: model.taskId,
					currentUserId: state.userId ?? undefined,
					deliveryMode: state.deliveryMode,
					deliveryCapability: state.deliveryCapability,
					canChangeDeliveryMode: true,
					onCreateComment: (input) =>
						Effect.runPromise(createDiffCommentWrite(state.userInfo, model.resourceOwnerUserId, input)),
					onReplyComment: (input) =>
						Effect.runPromise(replyDiffCommentWrite(state.userInfo, model.resourceOwnerUserId, input)),
					onEditComment: (input) => Effect.runPromise(editDiffCommentWrite(input)),
					canDeleteComment: true,
					canResolveComment: true,
					canDeliverThread: true,
					command: state.stackCommand ?? undefined,
				},
				onEmit: (event) =>
					Predicate.isTagged(event, 'HandledCommand')
						? WorkspaceMessage.HandledStackCommand({ id: event.id, handled: event.handled })
						: WorkspaceMessage.ReportedStackEvent({ event }),
			})
		}
	}
}

const reviewPaneOf = (h: Html.H<Message>, context: PaneContext) => {
	const { props, state, derived } = context
	const { model } = props
	const { visibility, isFullscreen } = derived
	const delivery = diffFeedbackDeliveryViewOf({
		capability: state.deliveryCapability,
		mode: state.deliveryMode,
		openThreads: derived.openThreads,
		progress: state.delivery,
	})
	return h.div
		.class('flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background font-mono')
		.attr('aria-label', 'Task diff review')
		.onMount(MeasureDiffPane({}).pipe(Mount.map((splitFits) => WorkspaceMessage.MeasuredPane({ splitFits }))))
		.children(
			DiffHeaderBar(h, {
				props: {
					diffStyle: derived.diffStyle,
					splitViewFits: state.splitFits,
					reviewedCount: visibility.reviewedIds.size,
					totalCount: visibility.files.rows.length,
					collapsedCount: model.collapsedIds.size,
					reviewedLines: model.reviewedLines,
					totalLines: model.totalLines,
					hideReviewed: visibility.hideReviewed,
					fileSort: visibility.fileSort,
					comparison: model.comparison,
					hasReviewActions: true,
					openCommentCount: model.comments.openRootCount,
					deliveryCapability: delivery.capability,
					deliveryMode: delivery.mode,
					canChangeDeliveryMode: true,
					canDeliverComments: true,
					canCopyComments: true,
					deliveryPending: delivery.pending,
					deliveryError: delivery.error,
					canResolveSentComments: delivery.hasRecovery,
					canCopyReviewLink: true,
					commentsPanelOpen: derived.commentsPanelOpen,
					canToggleCommentsPanel: isFullscreen,
					isFullscreen,
					canToggleFullscreen: true,
				},
				onEmit: (event) => WorkspaceMessage.ReportedHeaderEvent({ event }),
			}),
			reviewBodyOf(h, context),
			// Below the hotkey hints, which come and go with the focused target: anchored above
			// them the bar would move under the reader as they navigate.
			WiredOpenPullRequestBar(h, {
				props: {
					target: derived.deliveryTarget,
					taskId: model.taskId,
					openCommentCount: model.comments.openRootCount,
				},
			}),
		)
}

const paneClassName = (owner: FullscreenDiffPane, pane: FullscreenDiffPane) =>
	`h-full min-h-0 overflow-hidden ${owner === pane ? 'bg-accent/10' : ''}`

const commentsPanelOf = (h: Html.H<Message>, context: PaneContext) => {
	const { props, state, derived } = context
	const { model } = props
	const unresolvedThreadCount = model.comments.threads.filter((thread) => !thread.root.is_resolved).length
	const excerpts = memoOf(
		state.internals.excerpts,
		[derived.commentsPanelOpen, model.comments.threads, model.versions],
		() =>
			derived.commentsPanelOpen
				? extractDiffCommentExcerpts(model.comments.threads, (anchor) =>
						getTaskDiffAnchorComparison(anchor, model.versions),
					)
				: null,
	)
	const visibleThreads =
		state.commentsFilter === 'unresolved'
			? model.comments.threads.filter((thread) => !thread.root.is_resolved)
			: model.comments.threads
	return DiffCommentsPanel(h, {
		key: 'comments-panel',
		filter: state.commentsFilter,
		onFilterChange: (filter) => WorkspaceMessage.PickedCommentsFilter({ filter }),
		unresolvedCount: unresolvedThreadCount,
		totalCount: model.comments.threads.length,
		onClose: WorkspaceMessage.ClosedCommentsPanel(),
		children: visibleThreads.map((thread) =>
			DiffCommentPanelCard(h, {
				key: thread.root.id,
				props: {
					thread,
					excerpt: excerpts?.get(thread.root.id),
					canJump: true,
					taskId: model.taskId,
					currentUserId: state.userId ?? undefined,
					deliveryMode: state.deliveryMode,
					deliveryCapability: state.deliveryCapability,
					canChangeDeliveryMode: true,
					onReply: (input) =>
						Effect.runPromise(replyDiffCommentWrite(state.userInfo, model.resourceOwnerUserId, input)),
					onEdit: (input) => Effect.runPromise(editDiffCommentWrite(input)),
					canDelete: true,
					canCopyLink: true,
					canResolve: true,
					canDeliver: true,
				},
				onEmit: (event) => WorkspaceMessage.ReportedPanelCardEvent({ thread, event }),
			}),
		),
	})
}

const FILES_PANEL = 'diff-fullscreen-files'
const CONTENT_PANEL = 'diff-fullscreen-content'
const COMMENTS_PANEL = 'diff-fullscreen-comments'

const fullscreenLayoutOf = (h: Html.H<Message>, context: PaneContext, reviewPane: ReturnType<typeof reviewPaneOf>) => {
	const { props, state, derived } = context
	const { model } = props
	const { visibility } = derived
	const { panes } = state.internals
	const owner = state.fullscreenPaneOwner
	const commentsPanel = derived.commentsPanelOpen ? commentsPanelOf(h, context) : null
	const selectedPath = derived.selectedFile ? taskDiffDisplayPath(derived.selectedFile) : null
	const panels = [
		{ id: FILES_PANEL, defaultSize: '25%', minSize: '220px', maxSize: '45%' },
		{ id: CONTENT_PANEL, defaultSize: '75%', minSize: '40%' },
	]
	if (commentsPanel !== null) {
		panels.push({ id: COMMENTS_PANEL, defaultSize: '24%', minSize: '280px', maxSize: '45%' })
	}
	const treeHeader = h.div
		.attr('data-tauri-drag-region', hasTauriChrome() ? 'deep' : undefined)
		.class(
			`flex h-9 shrink-0 items-center pr-3 text-xs font-medium uppercase tracking-wide text-muted-foreground ${hasMacWindowControls() ? MAC_WINDOW_CONTROLS_INSET_CLASS : 'pl-3'}`,
		)
		.children(h.span.class('truncate').children('Changed files'))
	return ResizablePanelGroup(h, {
		props: {
			orientation: 'horizontal',
			defaultLayout: state.storedLayout ?? undefined,
			panels,
		},
		onEmit: {
			ChangedLayout: () => undefined,
			SettledLayout: ({ layout }) => WorkspaceMessage.SettledLayout({ layout }),
			ResizedPanel: () => undefined,
			HandledCommand: () => undefined,
		},
		view: (group) =>
			ResizableGroupRoot(h, group, { class: 'min-h-0 min-w-0 flex-1' }).children(
				ResizablePanel(h, group, { id: FILES_PANEL }).children(
					h.div
						.attr('tabindex', '-1')
						.attr('aria-label', 'Changed files pane')
						.attr('data-fullscreen-diff-pane', 'tree')
						.class(`${paneClassName(owner, 'tree')} flex flex-col bg-foreground/3 outline-none`)
						.onMount(TrackFullscreenPane({ panes, pane: 'tree' }))
						.on('pointerdown', WorkspaceMessage.OwnedPane({ pane: 'tree' }))
						.on('focusin', WorkspaceMessage.OwnedPane({ pane: 'tree' }))
						.children(
							treeHeader,
							h.div.class('min-h-0 flex-1 overflow-hidden').children(
								DiffFileTree(h, {
									props: {
										files: visibility.visibleFiles.map((file) => ({
											path: taskDiffDisplayPath(file),
											status: file.changeType,
											openCommentCount: model.comments.openRootCountByFile.get(file.id),
										})),
										selectedPath,
										order: visibility.treeOrder,
										status: visibility.files.status,
										error: visibility.files.error,
										command: state.treeCommand ?? undefined,
									},
									onEmit: {
										PickedFile: ({ path }) => WorkspaceMessage.PickedTreeFile({ path }),
										OpenedFocusedFile: () => WorkspaceMessage.OpenedTreeFocusedFile(),
									},
								}),
							),
						),
				),
				ResizableHandle(h, group, { after: FILES_PANEL, withHandle: true }),
				ResizablePanel(h, group, { id: CONTENT_PANEL }).children(
					h.div
						.attr('tabindex', '-1')
						.attr('aria-label', 'Diff editor pane')
						.attr('data-fullscreen-diff-pane', 'editor')
						.class(`${paneClassName(owner, 'editor')} outline-none`)
						.onMount(TrackFullscreenPane({ panes, pane: 'editor' }))
						.on('pointerdown', WorkspaceMessage.OwnedPane({ pane: 'editor' }))
						.on('focusin', WorkspaceMessage.OwnedPane({ pane: 'editor' }))
						.children(reviewPane),
				),
				commentsPanel === null
					? null
					: [
							ResizableHandle(h, group, { after: CONTENT_PANEL, withHandle: true }),
							ResizablePanel(h, group, { id: COMMENTS_PANEL }).children(
								h.div
									.attr('tabindex', '-1')
									.attr('aria-label', 'Comments pane')
									.attr('data-fullscreen-diff-pane', 'comments')
									.class(`${paneClassName(owner, 'comments')} outline-none`)
									.onMount(TrackFullscreenPane({ panes, pane: 'comments' }))
									.on('pointerdown', WorkspaceMessage.OwnedPane({ pane: 'comments' }))
									.on('focusin', WorkspaceMessage.OwnedPane({ pane: 'comments' }))
									.children(commentsPanel),
							),
						],
			),
	})
}

/* ------------------------------------------------------------------------------------------------ */
/* The component                                                                                     */
/* ------------------------------------------------------------------------------------------------ */

/** Owns the interaction between the optional file tree and the mounted diff pane. */
export const TaskDiffReviewWorkspace = Html.component({
	name: 'TaskDiffReviewWorkspace',
	props: TaskDiffReviewWorkspaceProps,
	model: WorkspaceModel,
	message: WorkspaceMessage,
	events: TaskDiffReviewWorkspaceEvents,
	reads: { diffStyle: { owner: DiffStyleProvider, optional: true } },
	restore: false,
}).make({
	init: ($) => {
		const { model, visibilityStore } = $.props
		const { hideReviewed, fileSort, revealedFileId, dismissedDeepLinkFileId } = visibilityStore.getState()
		const placement = model.activePlacement
		const target = $.props.deliveryTarget ?? TASK_TARGET
		return $.set({
			internals: createInternals(),
			fullscreenDiffStyle: useSettingsStore.getState().diffStyleFullscreen,
			reviewedEntries: useTaskDiffReviewMarksStore.getState().reviewedByTask[model.taskId],
			selectedFileId: useTaskDiffReviewStore.getState().selectedFileByTask[model.taskId] ?? null,
			hideReviewed,
			fileSort,
			revealedFileId,
			dismissedDeepLinkFileId,
			splitFits: true,
			fullscreenPaneOwner: 'editor',
			codeViewStarts: 0,
			commentsPanelChoice: true,
			commentsFilter: 'unresolved',
			userId: readBridge(AuthBridge).user?.id ?? null,
			userInfo: INITIAL_USER_INFO,
			deliveryMode: 'send-and-resolve',
			deliveryCapability: target.kind === 'task' ? TASK_DIFF_CAPABILITY : { kind: 'copy' },
			delivery: idleDiffFeedbackDelivery,
			treeCommand: null,
			stackCommand: null,
			pendingEscape: null,
			storedLayout: readStoredLayout(),
			registration: placement === null ? null : { taskId: model.taskId, placement },
			// The hooks' mount effect: take the recency order once, when the review opens.
		}).run(run(seedTaskDiffFileOrderEffect(visibilityStore, model.files)))
	},
	update: {
		ChangedFullscreenDiffStyle: ($, { style }) => $.evolve({ fullscreenDiffStyle: style }),
		ChangedReviewedEntries: ($, { entries }) => $.evolve({ reviewedEntries: entries }),
		ChangedSelectedFile: ($, { fileId }) => $.evolve({ selectedFileId: fileId }),
		ChangedHideReviewed: ($, { hideReviewed }) => $.evolve({ hideReviewed }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedRevealedFileId: ($, { fileId }) => $.evolve({ revealedFileId: fileId }),
		ChangedDismissedDeepLinkFileId: ($, { fileId }) => $.evolve({ dismissedDeepLinkFileId: fileId }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedDeliveryMode: ($, { mode }) => $.evolve({ deliveryMode: mode }),
		ChangedDeliveryCapability: ($, { capability }) => $.evolve({ deliveryCapability: capability }),
		MeasuredPane: ($, { splitFits }) => $.evolve({ splitFits }),
		StartedCodeView: ($) => $.evolve({ codeViewStarts: (starts) => starts + 1 }),
		IssuedStackAction: ($, { action }) => $.evolve({ stackCommand: (current) => nextCommand(current, action) }),
		RequestedNavigateToFile: ($, { fileId }) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			const input = navigationInputOf($.props, $.model, derived)
			return $.run(
				run(
					navigateToTaskDiffFile(input, fileId).pipe(
						Effect.catchDefect((defect) => Effect.logError('Could not navigate to the diff file', defect)),
					),
				),
			)
		},
		PressedReviewKey: ($, { request }) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			const input = navigationInputOf($.props, $.model, derived)
			return request === 'escape' ? escapeStep($, input) : $.run(run(runTaskDiffReviewRequest(request, input)))
		},
		PressedPaneKey: ($, { request }) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			const { panes } = $.model.internals
			const move = fullscreenPaneMove($.model.fullscreenPaneOwner, request)
			if (move !== null) {
				return focusPaneStep($, derived, move)
			}
			const action = fullscreenTreeAction(request)
			if (action !== null) {
				return $.evolve({ treeCommand: (current) => nextCommand(current, action) })
			}
			const step = fullscreenCommentsStep(request)
			return step === null ? $.model : $.run(run(stepFullscreenComments(panes, step)))
		},
		PressedDeliveryKey: ($) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			if ($.model.delivery.pending || derived.openThreads.length === 0) {
				return $.model
			}
			return deliverStep($, derived, {
				threads: derived.openThreads,
				mode: $.model.deliveryMode,
				forceCopy: false,
			})
		},
		ReportedHeaderEvent: ($, { event }) => {
			const { model, visibilityStore } = $.props
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			return Match.value(event).pipe(
				Match.tagsExhaustive({
					RequestedDiffStyle: ({ style }) =>
						derived.isFullscreen
							? $.run(run(Effect.sync(() => useSettingsStore.getState().setDiffStyleFullscreen(style))))
							: $.send(
									DiffStyleProvider,
									DiffStyleProviderEvents.RequestedDiffStyle({ diffStyle: style }),
								),
					RequestedHideReviewed: ({ hideReviewed }) =>
						$.run(
							run(
								setTaskDiffHideReviewedEffect({
									store: visibilityStore,
									taskId: model.taskId,
									files: model.files,
									reviewedIds: derived.visibility.reviewedIds,
									selectedFileId: $.model.selectedFileId,
									hideReviewed,
								}),
							),
						),
					RequestedFileSort: ({ sort }) =>
						$.run(
							run(
								setTaskDiffFileSortEffect({
									store: visibilityStore,
									files: model.files,
									fileSort: sort,
								}),
							),
						),
					RequestedComparison: ({ comparison }) =>
						$.run(run(Effect.sync(() => model.setComparison(comparison)))),
					RequestedMarkAllReviewed: () =>
						$.run(run(Effect.sync(() => model.reviewActions.markAllReviewed()))),
					RequestedMarkAllUnreviewed: () =>
						$.run(run(Effect.sync(() => model.reviewActions.markAllUnreviewed()))),
					RequestedCollapseAll: () => $.run(run(Effect.sync(() => model.reviewActions.collapseAll()))),
					RequestedExpandAll: () => $.run(run(Effect.sync(() => model.reviewActions.expandAll()))),
					RequestedResetReview: () => $.run(run(Effect.sync(() => model.reviewActions.resetReview()))),
					RequestedDeliveryMode: ({ mode }) => $.run(run(Effect.sync(() => setDeliveryMode(mode)))),
					RequestedDeliverComments: ({ mode }) =>
						deliverStep($, derived, { threads: derived.openThreads, mode, forceCopy: false }),
					RequestedCopyComments: () =>
						deliverStep($, derived, {
							threads: derived.openThreads,
							mode: $.model.deliveryMode,
							forceCopy: true,
						}),
					RequestedResolveSentComments: () => {
						const rootCommentIds = $.model.delivery.recoveryRootIds
						const progress = beginDiffCommentResolution($.model.delivery)
						if (rootCommentIds === null || progress === null) {
							return $.model
						}
						return $.evolve({ delivery: progress }).run(
							SendDelivery.make({
								work: resolveSentDiffComments({ taskId: model.taskId, rootCommentIds }),
							}),
						)
					},
					RequestedCopyReviewLink: () => $.run(run(copyDiffLinkWork($.props, derived, {}))),
					RequestedToggleCommentsPanel: () =>
						derived.commentsPanelOpen ? focusEditorStep($, false) : $.evolve({ commentsPanelChoice: true }),
					RequestedToggleFullscreen: () => $.emit(TaskDiffReviewWorkspaceEvents.RequestedToggleFullscreen()),
					RequestedClose: () => $.emit(TaskDiffReviewWorkspaceEvents.RequestedClose()),
				}),
			)
		},
		ReportedStackEvent: ($, { event }) => {
			const { model } = $.props
			const prepared = () => {
				const derived = deriveOf($.props, $.model, $.reads.diffStyle)
				return { derived, input: navigationInputOf($.props, $.model, derived) }
			}
			const fileById = (fileId: string) => fileOf(prepared().derived.visibility.visibleFiles, fileId)
			return Match.value(event).pipe(
				Match.tagsExhaustive({
					MovedPointer: ({ clientX, clientY, target }) =>
						// The pointer only takes over while the keyboard owns the focus: skip the rest without a Command.
						useTaskDiffFocusStore.getState().byTask[model.taskId]?.source === 'keyboard'
							? $.run(run(movePointerOverTaskDiff({ model }, { clientX, clientY, target })))
							: $.model,
					PointedTarget: ({ target, immediate, extendRange }) =>
						$.run(run(targetTaskDiffWithPointer(prepared().input, target, { immediate, extendRange }))),
					ChangedPointerRange: ({ fileId, range }) =>
						$.run(run(changeTaskDiffPointerRange(prepared().input, fileId, range))),
					RequestedPointerReviewAction: () => $.run(run(takeTaskDiffPointerOwnership(prepared().input))),
					ChangedReviewed: ({ fileId, reviewed }) => {
						const file = fileById(fileId)
						return file === undefined
							? $.model
							: $.run(run(changeTaskDiffReviewed(prepared().input, file, reviewed)))
					},
					ChangedCollapsed: ({ fileId, collapsed }) => {
						const file = fileById(fileId)
						return file === undefined
							? $.model
							: $.run(run(Effect.sync(() => model.setCollapsed(file, collapsed))))
					},
					RequestedOpenInEditor: ({ fileId }) => {
						const file = fileById(fileId)
						return file === undefined
							? $.model
							: $.run(run(Effect.sync(() => model.openFileInEditor?.(file))))
					},
					RequestedCopyFileLink: ({ fileId }) => {
						const file = fileById(fileId)
						return file === undefined
							? $.model
							: $.run(run(copyDiffLinkWork($.props, prepared().derived, { diffFileId: file.id })))
					},
					RequestedCopyFilePath: ({ fileId }) => {
						const file = fileById(fileId)
						return file === undefined ? $.model : $.run(run(Effect.sync(() => model.copyFilePath?.(file))))
					},
					RequestedCopyCommentLink: ({ rootCommentId }) =>
						$.run(run(copyCommentLinkWork($.props, prepared().derived, rootCommentId))),
					RequestedDeleteComment: ({ commentId }) => $.run(run(removeDiffCommentWrite({ commentId }))),
					RequestedResolveComment: ({ commentId, isResolved }) =>
						$.run(run(resolveDiffCommentWrite($.model.userInfo, { commentId, isResolved }))),
					RequestedDeliverThread: ({ rootCommentId, mode }) =>
						deliverThreadStep($, prepared().derived, rootCommentId, mode),
					RequestedChangeDeliveryMode: ({ mode }) => $.run(run(Effect.sync(() => setDeliveryMode(mode)))),
					// Answered through `HandledStackCommand`.
					HandledCommand: () => $.model,
				}),
			)
		},
		HandledStackCommand: ($, { id, handled }) => {
			if ($.model.pendingEscape !== id) {
				return $.model
			}
			const settled = $.evolve({ pendingEscape: null })
			if (handled) {
				return settled
			}
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			return settled.run(run(runTaskDiffReviewRequest('escape', navigationInputOf($.props, $.model, derived))))
		},
		ReportedPanelCardEvent: ($, { thread, event }) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			return Match.value(event).pipe(
				Match.tagsExhaustive({
					RequestedJump: () =>
						$.run(run(navigateToTaskDiffThread(navigationInputOf($.props, $.model, derived), thread))),
					RequestedCopyLink: ({ rootCommentId }) =>
						$.run(run(copyCommentLinkWork($.props, derived, rootCommentId))),
					RequestedDelete: ({ commentId }) => $.run(run(removeDiffCommentWrite({ commentId }))),
					RequestedResolve: ({ commentId, isResolved }) =>
						$.run(run(resolveDiffCommentWrite($.model.userInfo, { commentId, isResolved }))),
					RequestedDeliver: ({ rootCommentId, mode }) => deliverThreadStep($, derived, rootCommentId, mode),
					RequestedDeliveryModeChange: ({ mode }) => $.run(run(Effect.sync(() => setDeliveryMode(mode)))),
				}),
			)
		},
		PickedCommentsFilter: ($, { filter }) => $.evolve({ commentsFilter: filter }),
		ClosedCommentsPanel: ($) => focusEditorStep($, false),
		PickedTreeFile: ($, { path }) => {
			const derived = deriveOf($.props, $.model, $.reads.diffStyle)
			const file = derived.visibility.visibleFiles.find((candidate) => taskDiffDisplayPath(candidate) === path)
			if (file === undefined) {
				return $.model
			}
			const input = navigationInputOf($.props, $.model, derived)
			return $.run(
				run(
					navigateToTaskDiffFile(input, file.id).pipe(
						Effect.catchDefect((defect) => Effect.logError('Could not navigate to the diff file', defect)),
					),
				),
			)
		},
		OpenedTreeFocusedFile: ($) => focusPaneStep($, deriveOf($.props, $.model, $.reads.diffStyle), 'editor'),
		OwnedPane: ($, { pane }) => $.evolve({ fullscreenPaneOwner: pane }),
		SettledLayout: ($, { layout }) => $.evolve({ storedLayout: layout }).run(SaveLayout.make({ layout })),
		SettledDelivery: ($, { outcome }) => $.evolve({ delivery: settleDiffFeedbackDelivery(outcome) }),
	},
	subscriptions: ({ props, model: state }) => {
		const { model, visibilityStore } = props
		const { taskId } = model
		// The effects below do not read the navigation index, so the shared style the update would give does not matter here.
		const derived = deriveOf(props, state, undefined)
		const { isFullscreen, showFileTree, deliveryTarget } = derived
		const controller = taskDiffReviewControllerState(model, derived.navigationOptions)
		const target = model.deepLinkTarget
		const scope = hotkeyScopeOf(isFullscreen, deliveryTarget)
		const { registration } = state
		const deepLinkKey =
			target?.status === 'ready'
				? `${target.presentation}:${target.fileId ?? ''}:${target.rootCommentId ?? ''}:${state.codeViewStarts}`
				: null
		return [
			Subscription.make(
				'fullscreen-diff-style',
				zustandStream(useSettingsStore, (settings) => settings.diffStyleFullscreen).pipe(
					Stream.map((style) => WorkspaceMessage.ChangedFullscreenDiffStyle({ style })),
				),
			),
			Subscription.make('reviewed-entries', [taskId], ([id]) =>
				taskDiffReviewedEntriesStream(id).pipe(
					Stream.map((entries) => WorkspaceMessage.ChangedReviewedEntries({ entries })),
				),
			),
			Subscription.make('selected-file', [taskId], ([id]) =>
				taskDiffSelectedFileStream(id).pipe(
					Stream.map((fileId) => WorkspaceMessage.ChangedSelectedFile({ fileId })),
				),
			),
			Subscription.make('hide-reviewed', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (store) => store.hideReviewed).pipe(
					Stream.map((hideReviewed) => WorkspaceMessage.ChangedHideReviewed({ hideReviewed })),
				),
			),
			Subscription.make('file-sort', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (store) => store.fileSort).pipe(
					Stream.map((fileSort) => WorkspaceMessage.ChangedFileSort({ fileSort })),
				),
			),
			Subscription.make('revealed-file', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (store) => store.revealedFileId).pipe(
					Stream.map((fileId) => WorkspaceMessage.ChangedRevealedFileId({ fileId })),
				),
			),
			Subscription.make('dismissed-deep-link', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (store) => store.dismissedDeepLinkFileId).pipe(
					Stream.map((fileId) => WorkspaceMessage.ChangedDismissedDeepLinkFileId({ fileId })),
				),
			),
			Subscription.make(
				'auth-user',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => WorkspaceMessage.ChangedUserId({ userId })),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => WorkspaceMessage.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make(
				'delivery-mode',
				deliveryModeStream().pipe(Stream.map((mode) => WorkspaceMessage.ChangedDeliveryMode({ mode }))),
			),
			Subscription.make(
				'delivery-capability',
				[taskId, deliveryTarget.kind, deliveryTarget.kind === 'session' ? deliveryTarget.sessionId : ''],
				() =>
					diffFeedbackDeliveryCapabilityStream({ taskId, target: deliveryTarget }).pipe(
						Stream.map((capability) => WorkspaceMessage.ChangedDeliveryCapability({ capability })),
					),
			),
			registration !== null &&
				Subscription.make('task-diff-file-navigator', [registration.taskId, registration.placement], () =>
					holdNavigator(registration),
				),
			Subscription.make(
				'task-diff-review-hotkeys',
				[
					controller.enabled,
					controller.navigationEnabled,
					controller.isFullscreen,
					model.activePlacement ?? null,
				],
				([enabled, navigationEnabled, fullscreen, placement]) =>
					taskDiffReviewHotkeyStream({
						enabled,
						navigationEnabled,
						isFullscreen: fullscreen,
						placement: placement === 'sidebar' || placement === 'primary' ? placement : null,
					}).pipe(Stream.map((request) => WorkspaceMessage.PressedReviewKey({ request }))),
			),
			showFileTree &&
				model.activePresentation === 'fullscreen' &&
				Subscription.make('fullscreen-pane-hotkeys', [state.fullscreenPaneOwner], ([owner]) =>
					fullscreenPaneHotkeyStream(owner === 'tree' || owner === 'comments' ? owner : 'editor').pipe(
						Stream.map((request) => WorkspaceMessage.PressedPaneKey({ request })),
					),
				),
			derived.openThreads.length > 0 &&
				Subscription.make('diff-feedback-hotkey', [scope], ([hotkeyScope]) =>
					diffFeedbackHotkeyStream([hotkeyScope]).pipe(
						Stream.map(() => WorkspaceMessage.PressedDeliveryKey()),
					),
				),
			derived.stackActive &&
				Subscription.make('task-diff-code-view', [taskId], () => holdCodeView(state.internals, model)),
			derived.stackActive &&
				target?.status === 'ready' &&
				state.codeViewStarts > 0 &&
				deepLinkKey !== null &&
				Subscription.make('task-diff-deep-link-focus', [deepLinkKey], () =>
					Stream.fromEffect(
						applyTaskDiffDeepLinkTarget(navigationInputOf(props, state, derived), target),
					).pipe(Stream.drain),
				),
		]
	},
	view: (h, state) => {
		const { props } = h
		const derived = deriveOf(props, state, h.reads.diffStyle)
		const status = statusScreen(h, props.model.deepLinkTarget)
		if (status !== null) {
			return status
		}
		const context: PaneContext = { props, state, derived }
		const reviewPane = reviewPaneOf(h, context)
		if (!derived.showFileTree) {
			return reviewPane
		}
		return fullscreenLayoutOf(h, context, reviewPane)
	},
})
