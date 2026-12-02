import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import type { ArtifactPresentationHandle } from '@humanlayer/ui/artifact-viewer-v2'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import type { RichTextEditorRef } from '@humanlayer/ui/components/rich-text-editor.ui'
import type { PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Virtualizer } from '@tanstack/react-virtual'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { SetStateAction } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import { toast } from 'sonner'

import { readExpandedAgentsFromStore } from '@/components/conversation-stream/hooks/useConversationNavigation.ui'
import {
	conversationNavigationScrollStream,
	type ConversationNavigationState,
	makeConversationNavigationController,
	makeConversationNavigationState,
} from '@/components/conversation-stream/hooks/useConversationNavigation.ui'
import type {
	VirtualStreamItem,
	VisibleNavigationItem,
} from '@/components/conversation-stream/WiredConversationStream.ui'
import { DetailPageLoading, DetailPageNotFound } from '@/components/DetailPageStatus.ui'
import type { TaskDiffResource } from '@/components/diffs/task-diff-context.ui'
import { TaskDiffReads, TaskDiffScope } from '@/components/diffs/TaskDiffScope.ui'
import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { TaskPermissionsActions } from '@/components/TaskPermissionsActions.ui'
import { AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import {
	type TaskDiffCommentsRead,
	taskDiffComments,
	taskDiffCommentsStream,
} from '@/hooks/diffs/useTaskDiffComments.ui'
import { taskDiffFileRowsStream, taskDiffFilesResult } from '@/hooks/diffs/useTaskDiffFiles.ui'
import {
	collapseAllTaskDiffFiles,
	expandAllTaskDiffFiles,
	markAllTaskDiffUnreviewed,
	resetTaskDiffReview,
	setTaskDiffCollapsed,
	setTaskDiffComparison,
	setTaskDiffReviewed,
	taskDiffCollapsedEntriesStream,
	taskDiffComparisonStream,
	taskDiffReviewedEntriesStream,
	taskDiffUnmarkedEntriesStream,
} from '@/hooks/diffs/useTaskDiffReviewedState.ui'
import type { TaskDiffReviewModel, UseTaskDiffReviewModelOptions } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import {
	closeTaskDiffReviewFullscreen,
	closeTaskDiffReviewPrimary,
	closeTaskDiffReviewSidebar,
	markAllTaskDiffReviewedInReview,
	openTaskDiffReviewFile,
	openTaskDiffReviewFullscreen,
	openTaskDiffReviewIn,
	openTaskDiffReviewSidebar,
	selectTaskDiffReviewFile,
	setTaskDiffReviewPreferredPlacement,
	taskDiffReviewModel,
	taskDiffReviewPreferredPlacementStream,
	taskDiffReviewPresentationStream,
	taskDiffReviewSelectedFileStream,
	taskDiffReviewTaskStream,
	type TaskDiffReviewTask,
} from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import {
	decodeTaskDiffBaselines,
	decodeTaskDiffVersions,
	taskDiffBaselineRowsStream,
	taskDiffVersionRowsStream,
	taskDiffVersionsResult,
} from '@/hooks/diffs/useTaskDiffVersions.ui'
import { isHostOnlineStream } from '@/hooks/live-queries/use-is-host-online.ui'
import type { SessionHostSnapshot } from '@/hooks/live-queries/use-session-host-state.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import { artifactDownloadUrlsStream } from '@/hooks/live-queries/useArtifactDownloadUrls.ui'
import {
	existingSessionForNextStepStream,
	siblingSessionIdOf,
} from '@/hooks/live-queries/useExistingSessionForNextStep.ui'
import { taskArtifactsPrefetchStream } from '@/hooks/live-queries/useTaskArtifactsPrefetch.ui'
import { selectSmartEntryTarget } from '@/hooks/selectSmartEntryTarget'
import { toggleSessionArchiveEffect } from '@/hooks/session-detail/useSessionArchiveAndTask.ui'
import {
	applyDeepLinkArtifact,
	artifactViewerFieldsStream,
	changeFullscreen,
	changeSidebarTab,
	closeArtifactPanel,
	collapseSidebar,
	expandSidebar,
	onRightSidebarResize,
	openArtifactInPanel,
	resizeRightSidebarToMode,
	resolveCurrentArtifactOf,
	restoreSelectedArtifact,
	rightSidebarSizeStream,
	type ArtifactViewerFields,
	type RightSidebarSizeSnapshot,
	selectedArtifactImageUrlStream,
	type SessionDbArtifact,
	sessionArtifactPanelView,
	sessionArtifactsOf,
	sessionDbArtifactsStream,
} from '@/hooks/session-detail/useSessionArtifactPanel.ui'
import {
	autoAdvanceConfigOf,
	autoAdvanceTaskStream,
	isAutoAdvanceEnabledOf,
	iterateDialogSilencedStream,
	iterateRequestOf,
	iterateSlashCommandOf,
	navigateToIterateDraftEffect,
	setIterateDialogSilenced,
	terminalWorkingDirectoryOf,
	toggleAutoAdvanceEffect,
} from '@/hooks/session-detail/useSessionAutoAdvance.ui'
import {
	multiplayerPromptingEnabledStream,
	type SessionDetailDataInput,
	sessionDetailApprovalsStream,
	sessionDetailDataOf,
	sessionDetailEventsStream,
	sessionDetailQueuedMessagesStream,
	sessionDetailSessionStream,
	type SessionDetailSession,
	syncAuthReadyStream,
	taskForPermissionCheckOf,
} from '@/hooks/session-detail/useSessionDetailData.ui'
import {
	cancelFork,
	canForkSession,
	enterForkMode,
	firstUserMessageIdOf,
	forkableMessagesOf,
	forkConfirm,
	forkedFromMessageOf,
	forkFromMessage,
	forkSelectEvent,
	forkSelectionConfirm,
	type ForkSessionInput,
	type ForkState,
	initialForkState,
	setArchiveOnFork as withArchiveOnFork,
	setForkContent as withForkContent,
	userMessageCountOf,
} from '@/hooks/session-detail/useSessionForkMode.ui'
import {
	launchDaemonOptions,
	sessionHostAuthStream,
	sessionHostSnapshotStream,
	sessionHostStatus,
	type SessionHostAuth,
	sessionHostUsageLimitsStream,
} from '@/hooks/session-detail/useSessionHostStatus.ui'
import {
	dismissedNextStepEventIdStream,
	lastNextStepEventIdOf,
	lastNextStepSuggestionOf,
	navigateToSiblingEffect,
	nextStepVisibleOf,
	oldestPendingApprovalEventIdOf,
	proceedToNextStepEffect,
	scrollToEventEffect,
	scrollToNextStepEffect,
	scrollToPendingApprovalEffect,
} from '@/hooks/session-detail/useSessionNextStep.ui'
import {
	autoAcceptToggleModeOf,
	bypassNudgeOpenOf,
	bypassNudgeSilencedStream,
	bypassToggleOf,
	changePermissionMode,
	confirmBypassPermissions,
	disableBypassPermissions,
	setBypassNudgeSilenced,
} from '@/hooks/session-detail/useSessionPermissionControls.ui'
import type { PendingInterruptIntent } from '@/hooks/session-detail/useSessionSendControls.ui'
import {
	confirmBeforeInterruptingSubAgentsStream,
	continueSubmit,
	interruptAndSendMessage,
	interruptConfirm,
	interruptGateOf,
	interruptKeepsEditorText,
	interruptSession,
	sendNowGateOf,
	sendQueuedMessageNow,
	type SessionSubmitParams,
} from '@/hooks/session-detail/useSessionSendControls.ui'
import {
	sessionSidebarStoredStateStream,
	type SessionSidebarState,
	setSessionSidebarTab,
} from '@/hooks/session-detail/useSessionSidebarState.ui'
import { submitWithApprovalCheck } from '@/hooks/session-detail/useSessionSubmitWithApprovalCheck.ui'
import { workspaceBaseDirectoryStream } from '@/hooks/session-detail/useWorkspaceBaseDirectory.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useNavigationHistoryStore } from '@/hooks/stores/navigationHistoryStore'
import { useRightSidebarSizeStore } from '@/hooks/stores/rightSidebarSizeStore'
import type { RightSidebarMode } from '@/hooks/stores/rightSidebarSizeStore'
import { createSessionUiStore } from '@/hooks/stores/sessionUiStore.ui'
import { type SessionUiStore, SessionUiStoreSchema } from '@/hooks/stores/sessionUiStore.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	type DiffComparison,
	getTaskDiffComparison,
	type TaskDiffCollapsedMark,
	type TaskDiffReviewMark,
	useTaskDiffReviewMarksStore,
} from '@/hooks/stores/taskDiffReviewMarksStore'
import {
	type DiffReviewPlacement,
	type DiffReviewPresentationState,
	useTaskDiffReviewStore,
} from '@/hooks/stores/taskDiffReviewStore'
import { type TaskDiffVisibilityStore, taskDiffVisibilityStream } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import {
	applyLaunchEvent,
	beginLaunch,
	canLaunchDaemon,
	createInitialLaunchDaemonState,
	expireHostWait,
	hostOnlineIdentity,
	hostWaitExpiryStream,
	isLaunchDaemonRunning,
	launchDaemon,
	type LaunchDaemonEvent,
	type LaunchDaemonState,
	launchDaemonView,
	localDaemonEnabledStream,
	type UseLaunchDaemonOptions,
	verifiedClaudePathStream,
} from '@/hooks/use-launch-daemon.ui'
import { eventInViewportStream } from '@/hooks/useEventInViewport.ui'
import { markSessionRead } from '@/hooks/useMarkSessionRead.ui'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { dismissNudge, nudgeDismissedStream, readNudgeDismissed } from '@/hooks/usePermissionNudge.ui'
import { launchProjectSession, sessionActions } from '@/hooks/useSessionActions.ui'
import type { PaletteIcon } from '@/hooks/useSessionCommandPaletteActions.ui'
import { toggleAgentGroup } from '@/hooks/useSessionEvents.ui'
import { sessionPermissionsOf } from '@/hooks/useSessionPermissions.ui'
import {
	firedSmartEntry,
	initSmartEntry,
	runSmartEntryTarget,
	smartEntryFrameStream,
	smartEntryReady,
	type SmartEntryState,
} from '@/hooks/useSmartSessionEntryScroll.ui'
import { type TaskPermissions, taskPermissionsOf, taskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { taskSettingsOf, taskUserSettingsStream } from '@/hooks/useTaskSettings.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { resolveArtifactViewerMode } from '@/lib/artifact-viewer-mode'
import { copyFilePath, openFileInEditor } from '@/lib/file-opener'
import { bigintToNumber } from '@/utils/session-transforms'

import { SessionKeyboardBindings, SessionPaletteBindings } from './SessionDetailBindings.ui'
import { SessionTaskAssignmentDialog } from './SessionTaskAssignmentDialog.ui'

// -- Helpers ---------------------------------------------------------------------------------------------------------

interface Ref<T> {
	current: T
}

// A channel from plain callbacks to the owning component: the callbacks this file hands to React-shaped consumers
// (`state.archiveTask.setIsTaskAssignmentOpen(true)`) are called from their Commands, not from `update`. The owner declares
// a Subscription on its own outbox, and each call is one message. One outbox per instance, held in its Model.
export interface Outbox<Msg> {
	send: ((message: Msg) => void) | null
}

export const makeOutbox = <Msg>(): Outbox<Msg> => ({ send: null })

export const outboxStream = <Msg>(outbox: Outbox<Msg>): Stream.Stream<Msg> =>
	Stream.callback<Msg>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				outbox.send = (message) => {
					Queue.offerUnsafe(queue, message)
				}
			}),
			() =>
				Effect.sync(() => {
					outbox.send = null
				}),
		),
	)

// One-entry memo by argument identity, per instance (made in `init`).
export const memoLast = <Args extends ReadonlyArray<unknown>, A>(
	compute: (...args: Args) => A,
): ((...args: Args) => A) => {
	let last: { readonly args: Args; readonly value: A } | undefined
	return (...args) => {
		if (last !== undefined && last.args.every((arg, index) => Object.is(arg, args[index]))) {
			return last.value
		}
		const value = compute(...args)
		last = { args, value }
		return value
	}
}

// The same over the fields of one input object.
export const memoFields = <I extends object, A>(compute: (input: I) => A): ((input: I) => A) => {
	let last: { readonly input: I; readonly value: A } | undefined
	return (input) => {
		const previous = last
		if (previous !== undefined) {
			const keys = Object.keys(input)
			const fresh =
				keys.length === Object.keys(previous.input).length &&
				keys.every((key) => Object.is(Reflect.get(input, key), Reflect.get(previous.input, key)))
			if (fresh) {
				return previous.value
			}
		}
		const value = compute(input)
		last = { input, value }
		return value
	}
}

// What `useState`'s setter took: a value, or an updater of the previous one (resolved against the render that made the callback).
const settled = <T>(value: SetStateAction<T>, previous: T): T => (value instanceof Function ? value(previous) : value)

// `useCopyToClipboard`: the clipboard API, or a hidden textarea when it is missing or rejects.
const oldSchoolCopy = (text: string) => {
	const tempTextArea = document.createElement('textarea')
	tempTextArea.value = text
	document.body.appendChild(tempTextArea)
	tempTextArea.select()
	document.execCommand('copy')
	document.body.removeChild(tempTextArea)
}

const copyEffect = (content: string): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success('Copied to clipboard')
	}).pipe(
		Effect.andThen(
			Effect.tryPromise(() => {
				if (navigator.clipboard?.writeText === undefined) {
					return Promise.reject(new Error('writeText not supported'))
				}
				return navigator.clipboard.writeText(content)
			}),
		),
		Effect.catchCause(() => Effect.sync(() => oldSchoolCopy(content))),
	)

// Any Effect, run as a Command that reports nothing: what the plain callbacks below ask their owner to do.
export const RunProviderEffect = Command.make(
	'app/session-detail/RunProviderEffect',
	{ args: { effect: opaque<Effect.Effect<void>>() } },
	({ effect }) => effect.pipe(Effect.as(Component.noop)),
)

// -- Context owners --------------------------------------------------------------------------------------------------

// A component whose view is its `children` slot: the way a view returns several siblings with no wrapper element.
export const Fragment = Html.component({
	name: 'SessionDetailFragment',
	props: Schema.Struct({}),
	model: Schema.Null,
	message: Schema.Never,
	slots: ['children'],
	restore: false,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => h.slots.children,
})

export interface SessionDetailShared {
	readonly detail: SessionDetailContextValue
	readonly sessionUiStore: SessionUiStore
}

/**
 * The port of `SessionDetailContext.Provider` and `SessionUiStoreProvider` for what is drawn under a session that exists.
 * Read it with `reads: { sessionDetail: SessionDetailContextProvider }`: `h.reads.sessionDetail.detail` is what
 * `useSessionDetail()` returned and `.sessionUiStore` what `useSessionUiStoreApi()` returned. Callbacks on `detail` are
 * called from Commands, as the ports that take `sessionDetail` as a prop do.
 */
export const SessionDetailContextProvider = Html.component({
	name: 'SessionDetailContextProvider',
	props: Schema.Struct({ detail: opaque<SessionDetailContextValue>(), sessionUiStore: SessionUiStoreSchema }),
	model: Schema.Null,
	message: Schema.Never,
	restore: false,
	shares: {
		value: ({ props }): SessionDetailShared => ({ detail: props.detail, sessionUiStore: props.sessionUiStore }),
	},
}).make({
	init: () => null,
	update: ($) => $.model,
})

/**
 * The port of `SessionDiffContext.Provider`: the task diff review model of the session's task, shared with everything
 * drawn under a session that has a task. Read it with `reads: { sessionDiff: { owner: SessionDiffContextProvider, optional:
 * true } }`: `h.reads.sessionDiff` is what `useOptionalSessionDiff()` returned (`undefined` where it returned `null`).
 */
export const SessionDiffContextProvider = Html.component({
	name: 'SessionDiffContextProvider',
	props: Schema.Struct({ review: opaque<TaskDiffReviewModel>() }),
	model: Schema.Null,
	message: Schema.Never,
	restore: false,
	shares: {
		value: ({ props }) => props.review,
	},
}).make({
	init: () => null,
	update: ($) => $.model,
})

// -- The task diff review of the session's task ----------------------------------------------------------------------

type SearchDiff = NonNullable<UseTaskDiffReviewModelOptions['deepLinkSearch']>
const SearchDiffSchema = Schema.NullOr(opaque<SearchDiff>())

type FilesLiveRead = Stream.Success<ReturnType<typeof taskDiffFileRowsStream>>
type BaselinesLiveRead = Stream.Success<ReturnType<typeof taskDiffBaselineRowsStream>>
type VersionsLiveRead = Stream.Success<ReturnType<typeof taskDiffVersionRowsStream>>
type Marks = Readonly<Record<string, TaskDiffReviewMark>>
type CollapsedMarks = Readonly<Record<string, TaskDiffCollapsedMark>>
type FileOrder = readonly string[]

const FileSort = Schema.Literals(['path', 'recent'])

const SessionDiffReviewMessage = UiSchema.TaggedEnum({
	RequestedEffect: { effect: opaque<Effect.Effect<void>>() },
	ChangedTask: { task: opaque<TaskDiffReviewTask | undefined>() },
	ChangedFiles: { read: opaque<FilesLiveRead>() },
	ChangedFileSort: { fileSort: FileSort },
	ChangedFileOrder: { ids: opaque<FileOrder>() },
	ChangedBaselines: { read: opaque<BaselinesLiveRead>() },
	ChangedVersions: { read: opaque<VersionsLiveRead>() },
	ChangedReviewedEntries: { entries: opaque<Marks>() },
	ChangedUnmarkedEntries: { entries: opaque<Marks>() },
	ChangedCollapsedEntries: { entries: opaque<CollapsedMarks>() },
	ChangedComparison: { comparison: opaque<DiffComparison>() },
	ChangedComments: { read: opaque<TaskDiffCommentsRead>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedSelectedFile: { fileId: Schema.NullOr(Schema.String) },
	ChangedPresentation: { presentation: opaque<DiffReviewPresentationState>() },
	ChangedPreferredPlacement: { placement: opaque<DiffReviewPlacement>() },
	ChangedDismissedDeepLink: { fileId: Schema.NullOr(Schema.String) },
})
type DiffMessage = typeof SessionDiffReviewMessage.Type

// The memos `useTaskDiffReviewModel`'s `useMemo`s were, per instance.
const makeDiffDerive = () => ({
	files: memoFields(taskDiffFilesResult),
	baselines: memoLast(decodeTaskDiffBaselines),
	versions: memoLast(decodeTaskDiffVersions),
	versionsResult: memoFields(taskDiffVersionsResult),
	comments: memoLast(taskDiffComments),
	review: memoFields(taskDiffReviewModel),
})
type DiffDerive = ReturnType<typeof makeDiffDerive>

// What the model's `openFileInEditor` and `copyFilePath` do: the session's, or the task page's.
export interface DiffFileActions {
	readonly openFileInEditor: (file: { readonly repoId: string; readonly path: string }) => void
	readonly copyFilePath: (file: { readonly repoId: string; readonly path: string }) => void
}

const SessionDiffReviewProps = Schema.Struct({
	taskId: Schema.String,
	resource: opaque<TaskDiffResource>(),
	visibilityStore: opaque<TaskDiffVisibilityStore>(),
	fileActions: opaque<DiffFileActions>(),
	searchDiff: SearchDiffSchema,
})
type SessionDiffReviewProps = typeof SessionDiffReviewProps.Type

const diffReviewOf = (
	model: {
		readonly task: TaskDiffReviewTask | undefined
		readonly filesRead: FilesLiveRead
		readonly fileSort: 'path' | 'recent'
		readonly fileOrderIds: FileOrder
		readonly baselinesRead: BaselinesLiveRead
		readonly versionsRead: VersionsLiveRead
		readonly reviewedEntries: Marks
		readonly unmarkedEntries: Marks
		readonly collapsedEntries: CollapsedMarks
		readonly comparison: DiffComparison
		readonly commentsRead: TaskDiffCommentsRead
		readonly members: OrgMembersState
		readonly selectedFileId: string | null
		readonly presentation: DiffReviewPresentationState
		readonly storedPreferredPlacement: DiffReviewPlacement
		readonly dismissedDeepLinkFileId: string | null
		readonly derive: DiffDerive
		readonly outbox: Outbox<DiffMessage>
	},
	props: SessionDiffReviewProps,
): TaskDiffReviewModel => {
	const { taskId, resource, visibilityStore, fileActions, searchDiff } = props
	const { task, derive } = model
	const run = (effect: Effect.Effect<void>) => {
		model.outbox.send?.(SessionDiffReviewMessage.RequestedEffect({ effect }))
	}
	const files = derive.files({
		taskId,
		organizationId: task?.organization_id,
		workspaceId: task?.workspace_id ?? null,
		workspaceState: task?.workspace_state ?? null,
		filesStatus: resource.filesStatus,
		filesError: resource.filesError,
		streamRows: model.filesRead.data,
		fileSort: model.fileSort,
		fileOrderIds: model.fileOrderIds,
	})
	const versions = derive.versionsResult({
		taskId,
		organizationId: task?.organization_id,
		resource,
		baselines: derive.baselines(model.baselinesRead.data),
		versions: derive.versions(model.versionsRead.data),
	})
	const { data, actionContext } = (() => {
		const result = derive.review({
			taskId,
			deepLinkSearch: searchDiff,
			task,
			files,
			versions,
			comparison: model.comparison,
			reviewedEntries: model.reviewedEntries,
			unmarkedEntries: model.unmarkedEntries,
			collapsedEntries: model.collapsedEntries,
			comments: derive.comments(model.commentsRead, model.members),
			selectedFileId: model.selectedFileId,
			presentation: model.presentation,
			storedPreferredPlacement: model.storedPreferredPlacement,
			dismissedDeepLinkFileId: model.dismissedDeepLinkFileId,
			visibilityStore,
		})
		return { data: result.model, actionContext: result.actionContext }
	})()
	const fileKeys = files.rows
	return {
		...data,
		setComparison: (comparison) => run(setTaskDiffComparison(taskId, comparison)),
		reviewActions: {
			markAllReviewed: () => run(markAllTaskDiffReviewedInReview(actionContext)),
			markAllUnreviewed: () => run(markAllTaskDiffUnreviewed(taskId, fileKeys)),
			collapseAll: () => run(collapseAllTaskDiffFiles(taskId, fileKeys)),
			expandAll: () => run(expandAllTaskDiffFiles(taskId, fileKeys)),
			resetReview: () => run(resetTaskDiffReview(taskId, fileKeys)),
		},
		selectFile: (fileId) => run(selectTaskDiffReviewFile(actionContext, fileId)),
		// Returns the placement the open uses, as the hook did; the writes follow in the owner.
		openFile: (fileId) => {
			run(openTaskDiffReviewFile(actionContext, fileId))
			return actionContext.preferredPlacement
		},
		openIn: (placement, fileId) => run(openTaskDiffReviewIn(actionContext, placement, fileId)),
		openSidebar: (fileId) => run(openTaskDiffReviewSidebar(actionContext, fileId)),
		openFullscreen: () => run(openTaskDiffReviewFullscreen(actionContext)),
		closeFullscreen: () => run(closeTaskDiffReviewFullscreen(actionContext)),
		closePrimary: () => run(closeTaskDiffReviewPrimary(actionContext)),
		closeSidebar: () => run(closeTaskDiffReviewSidebar(actionContext)),
		setPreferredPlacement: (placement) =>
			run(setTaskDiffReviewPreferredPlacement(actionContext.allowPrimary, placement)),
		setReviewed: (file, reviewed) => run(setTaskDiffReviewed(taskId, file, reviewed)),
		setCollapsed: (file, collapsed) => run(setTaskDiffCollapsed(taskId, file, collapsed)),
		openFileInEditor: (file) => fileActions.openFileInEditor(file),
		copyFilePath: (file) => fileActions.copyFilePath(file),
	}
}

// The owner of the task diff review: the port of `SessionDetailWithDiff`'s `useTaskDiffReviewModel(taskId, ...)`. It keeps
// what each of the hook's parts read in its Model and shares the composed model (`SessionDiffContextProvider`). It draws
// `TaskPermissionsActions` after its children. The task page uses it too, with its own `fileActions`.
const SessionDiffReviewHeadless = Html.component({
	name: 'SessionDiffReviewOwner',
	props: SessionDiffReviewProps,
	model: Schema.Struct({
		task: opaque<TaskDiffReviewTask | undefined>(),
		filesRead: opaque<FilesLiveRead>(),
		fileSort: FileSort,
		fileOrderIds: opaque<FileOrder>(),
		baselinesRead: opaque<BaselinesLiveRead>(),
		versionsRead: opaque<VersionsLiveRead>(),
		reviewedEntries: opaque<Marks>(),
		unmarkedEntries: opaque<Marks>(),
		collapsedEntries: opaque<CollapsedMarks>(),
		comparison: opaque<DiffComparison>(),
		commentsRead: opaque<TaskDiffCommentsRead>(),
		members: opaque<OrgMembersState>(),
		selectedFileId: Schema.NullOr(Schema.String),
		presentation: opaque<DiffReviewPresentationState>(),
		storedPreferredPlacement: opaque<DiffReviewPlacement>(),
		dismissedDeepLinkFileId: Schema.NullOr(Schema.String),
		derive: opaque<DiffDerive>(),
		outbox: opaque<Outbox<DiffMessage>>(),
	}),
	message: SessionDiffReviewMessage,
	restore: false,
}).make({
	init: ({ props }) => {
		const visibility = props.visibilityStore.getState()
		return {
			task: undefined,
			filesRead: noLiveQueryRead(),
			fileSort: visibility.fileSort,
			fileOrderIds: visibility.fileOrderIds,
			baselinesRead: noLiveQueryRead(),
			versionsRead: noLiveQueryRead(),
			reviewedEntries: {},
			unmarkedEntries: {},
			collapsedEntries: {},
			comparison: getTaskDiffComparison(useTaskDiffReviewMarksStore.getState(), props.taskId),
			commentsRead: noLiveQueryRead(),
			members: { membersMap: new Map(), isLoading: true },
			selectedFileId: null,
			presentation: { active: null, fullscreenOrigin: null },
			storedPreferredPlacement: useTaskDiffReviewStore.getState().preferredPlacement,
			dismissedDeepLinkFileId: visibility.dismissedDeepLinkFileId,
			derive: makeDiffDerive(),
			outbox: makeOutbox<DiffMessage>(),
		}
	},
	update: {
		RequestedEffect: ($, { effect }) => $.run(RunProviderEffect.make({ effect })),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedFiles: ($, { read }) => $.evolve({ filesRead: read }),
		ChangedFileSort: ($, { fileSort }) => $.evolve({ fileSort }),
		ChangedFileOrder: ($, { ids }) => $.evolve({ fileOrderIds: ids }),
		ChangedBaselines: ($, { read }) => $.evolve({ baselinesRead: read }),
		ChangedVersions: ($, { read }) => $.evolve({ versionsRead: read }),
		ChangedReviewedEntries: ($, { entries }) => $.evolve({ reviewedEntries: entries }),
		ChangedUnmarkedEntries: ($, { entries }) => $.evolve({ unmarkedEntries: entries }),
		ChangedCollapsedEntries: ($, { entries }) => $.evolve({ collapsedEntries: entries }),
		ChangedComparison: ($, { comparison }) => $.evolve({ comparison }),
		ChangedComments: ($, { read }) => $.evolve({ commentsRead: read }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedSelectedFile: ($, { fileId }) => $.evolve({ selectedFileId: fileId }),
		ChangedPresentation: ($, { presentation }) => $.evolve({ presentation }),
		ChangedPreferredPlacement: ($, { placement }) => $.evolve({ storedPreferredPlacement: placement }),
		ChangedDismissedDeepLink: ($, { fileId }) => $.evolve({ dismissedDeepLinkFileId: fileId }),
	},
	subscriptions: ({ props, model }) => {
		const { taskId, resource, visibilityStore } = props
		const filesOpen = resource.filesStatus === 'ready' && resource.databases.files !== null
		const versionsOpen = resource.versionsStatus === 'ready' && resource.databases.versions !== null
		const Msg = SessionDiffReviewMessage
		return [
			Subscription.make('outbox', outboxStream(model.outbox)),
			Subscription.make('task', [taskId], ([id]) =>
				taskDiffReviewTaskStream(id).pipe(Stream.map((task) => Msg.ChangedTask({ task }))),
			),
			Subscription.make('files', [filesOpen], ([open]) =>
				taskDiffFileRowsStream(open ? resource.databases.files : null).pipe(
					Stream.map((read) => Msg.ChangedFiles({ read })),
				),
			),
			Subscription.make('file-sort', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.fileSort).pipe(
					Stream.map((fileSort) => Msg.ChangedFileSort({ fileSort })),
				),
			),
			Subscription.make('file-order', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.fileOrderIds).pipe(
					Stream.map((ids) => Msg.ChangedFileOrder({ ids })),
				),
			),
			Subscription.make('baselines', [versionsOpen], ([open]) =>
				taskDiffBaselineRowsStream(open ? resource.databases.versions : null).pipe(
					Stream.map((read) => Msg.ChangedBaselines({ read })),
				),
			),
			Subscription.make('versions', [versionsOpen], ([open]) =>
				taskDiffVersionRowsStream(open ? resource.databases.versions : null).pipe(
					Stream.map((read) => Msg.ChangedVersions({ read })),
				),
			),
			Subscription.make('reviewed-entries', [taskId], ([id]) =>
				taskDiffReviewedEntriesStream(id).pipe(
					Stream.map((entries) => Msg.ChangedReviewedEntries({ entries })),
				),
			),
			Subscription.make('unmarked-entries', [taskId], ([id]) =>
				taskDiffUnmarkedEntriesStream(id).pipe(
					Stream.map((entries) => Msg.ChangedUnmarkedEntries({ entries })),
				),
			),
			Subscription.make('collapsed-entries', [taskId], ([id]) =>
				taskDiffCollapsedEntriesStream(id).pipe(
					Stream.map((entries) => Msg.ChangedCollapsedEntries({ entries })),
				),
			),
			Subscription.make('comparison', [taskId], ([id]) =>
				taskDiffComparisonStream(id).pipe(Stream.map((comparison) => Msg.ChangedComparison({ comparison }))),
			),
			Subscription.make('comments', [taskId], ([id]) =>
				taskDiffCommentsStream(id).pipe(Stream.map((read) => Msg.ChangedComments({ read }))),
			),
			Subscription.make(
				'members',
				orgMembersStream().pipe(Stream.map((members) => Msg.ChangedMembers({ members }))),
			),
			Subscription.make('selected-file', [taskId], ([id]) =>
				taskDiffReviewSelectedFileStream(id).pipe(Stream.map((fileId) => Msg.ChangedSelectedFile({ fileId }))),
			),
			Subscription.make('presentation', [taskId], ([id]) =>
				taskDiffReviewPresentationStream(id).pipe(
					Stream.map((presentation) => Msg.ChangedPresentation({ presentation })),
				),
			),
			Subscription.make(
				'preferred-placement',
				taskDiffReviewPreferredPlacementStream().pipe(
					Stream.map((placement) => Msg.ChangedPreferredPlacement({ placement })),
				),
			),
			Subscription.make('dismissed-deep-link', [taskId], () =>
				taskDiffVisibilityStream(visibilityStore, (state) => state.dismissedDeepLinkFileId).pipe(
					Stream.map((fileId) => Msg.ChangedDismissedDeepLink({ fileId })),
				),
			),
		]
	},
	parts: (p, model) => ({ review: diffReviewOf(model, p.props) }),
})

// The owner as a function: the providers wrap what the caller passes through closures, because slot content only sees the
// owners above the component that owns the slot. `children` is placed under `SessionDiffContextProvider`.
export const SessionDiffReviewOwner = <Msg, R = never>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: typeof SessionDiffReviewProps.Type
		readonly slots: { readonly children?: View.Input<Msg, R> }
	},
) =>
	SessionDiffReviewHeadless(h, {
		key: input.key,
		props: input.props,
		view: (owner) =>
			SessionDiffContextProvider(h, {
				props: { review: owner.review },
				view: () =>
					Fragment(h, {
						key: 'review',
						props: {},
						slots: {
							children: [
								Fragment(h, { key: 'content', props: {}, slots: { children: input.slots.children } }),
								TaskPermissionsActions(h, { props: { taskId: input.props.taskId } }),
							],
						},
					}),
			}),
	})

// `SessionDetailWithDiff`: what `useTaskDiffDatabases()` and the task's visibility store hold are read where the task's diff scope
// shares them, and passed to the owner as props (a Subscription cannot read them).
const SessionDetailWithDiff = <Msg, R = never>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: {
			readonly taskId: string
			readonly detail: SessionDetailContextValue
			readonly searchDiff: SearchDiff | null
		}
		readonly slots: { readonly children?: View.Input<Msg, R> }
	},
) =>
	TaskDiffReads(h, {
		props: {},
		view: (reads) =>
			SessionDiffReviewOwner(h, {
				key: input.props.taskId,
				props: {
					taskId: input.props.taskId,
					resource: reads.resource,
					visibilityStore: reads.visibilityStore,
					fileActions: {
						openFileInEditor: (file) => input.props.detail.handleOpenFile(`${file.repoId}/${file.path}`),
						copyFilePath: (file) => input.props.detail.handleCopyFilePath(`${file.repoId}/${file.path}`),
					},
					searchDiff: input.props.searchDiff,
				},
				slots: input.slots,
			}),
	})

// -- The session detail state ----------------------------------------------------------------------------------------

type SessionRead = Stream.Success<ReturnType<typeof sessionDetailSessionStream>>
type EventsRead = Stream.Success<ReturnType<typeof sessionDetailEventsStream>>
type ApprovalsRead = Stream.Success<ReturnType<typeof sessionDetailApprovalsStream>>
type QueuedMessagesRead = Stream.Success<ReturnType<typeof sessionDetailQueuedMessagesStream>>
type AutoAdvanceTaskRead = Stream.Success<ReturnType<typeof autoAdvanceTaskStream>>
type UserSettingsRead = Stream.Success<ReturnType<typeof taskUserSettingsStream>>
type SiblingRead = Stream.Success<ReturnType<typeof existingSessionForNextStepStream>>
type SelectedArtifactRead = Stream.Success<
	ReturnType<typeof import('@/hooks/live-queries/useArtifactContent.ui').artifactContentStream>
>
// What `useSessionActions()` returned: the actions, plus the project launch entry point and its (never drawn) dialog.
type SessionActionsValue = ReturnType<typeof sessionActions> & {
	readonly launchProjectSession: (params: Parameters<typeof launchProjectSession>[1]) => Promise<void>
	readonly repositorySourceSetupDialog: null
}

// What the hooks held in refs, kept as plain `{ current }` objects the consumers fill (`virtualizerRef.current = ...`).
interface SessionRefs {
	readonly continueEditor: Ref<RichTextEditorRef | null>
	readonly virtualizer: Ref<Virtualizer<HTMLDivElement, Element> | null>
	readonly visibleEventIndex: Ref<Map<string, number>>
	readonly visibleItemCount: Ref<number>
	readonly visibleItems: Ref<VisibleNavigationItem[]>
	readonly virtualItems: Ref<VirtualStreamItem[] | null>
	readonly scrollContainer: Ref<HTMLDivElement | null>
	readonly presentationHandle: Ref<ArtifactPresentationHandle | null>
	readonly sidebarPanel: Ref<PanelImperativeHandle | null>
	readonly isApplyingStoredSidebarSize: Ref<boolean>
	readonly navigationState: ConversationNavigationState
	readonly outbox: Outbox<Message>
	readonly actionsCache: { key: ReadonlyArray<unknown> | null; value: ReturnType<typeof sessionActions> | null }
	readonly memo: ReturnType<typeof makeMemo>
}

const makeMemo = () => ({
	data: memoLast(
		(
			sessionRead: SessionRead,
			eventsRead: EventsRead,
			approvalsRead: ApprovalsRead,
			queuedMessagesRead: QueuedMessagesRead,
			syncAuthReady: boolean,
			multiplayerPromptingEnabled: boolean,
			org: OrgMembersState,
			taskPermissions: TaskPermissions,
			userId: string | undefined,
			nowMillis: number,
		) => {
			const input: SessionDetailDataInput = {
				sessionRead,
				eventsRead,
				approvalsRead,
				queuedMessagesRead,
				syncAuthReady,
				multiplayerPromptingEnabled,
				membersMap: org.membersMap,
				taskPermissions,
				userId,
				nowMillis,
			}
			return sessionDetailDataOf(input)
		},
	),
	sessionArtifacts: memoLast(sessionArtifactsOf),
	resolveCurrentArtifact: memoLast(resolveCurrentArtifactOf),
	userMessageCount: memoLast(userMessageCountOf),
	firstUserMessageId: memoLast(firstUserMessageIdOf),
	forkableMessages: memoLast(forkableMessagesOf),
})

const NO_ROWS: ReadonlyArray<SessionDbArtifact> = []

const pendingRead = <A extends { isReady: boolean; isLoading: boolean }>(read: A): A => ({
	...read,
	isReady: false,
	isLoading: true,
})

const SessionDetailMessage = UiSchema.TaggedEnum({
	RequestedEffect: { effect: opaque<Effect.Effect<void>>() },
	// What the live reads and stores reported
	ChangedAuthUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { info: opaque<UserInfoState>() },
	ChangedSession: { read: opaque<SessionRead>() },
	ChangedEvents: { read: opaque<EventsRead>() },
	ChangedApprovals: { read: opaque<ApprovalsRead>() },
	ChangedQueuedMessages: { read: opaque<QueuedMessagesRead>() },
	ChangedSyncAuthReady: { ready: Schema.Boolean },
	ChangedMultiplayerPromptingEnabled: { enabled: Schema.Boolean },
	ChangedOrgMembers: { org: opaque<OrgMembersState>() },
	ChangedTaskPermissions: { permissions: opaque<TaskPermissions>() },
	Ticked: { now: Schema.Number },
	ChangedHostSnapshot: { snapshot: opaque<SessionHostSnapshot>() },
	ChangedHostUsageLimits: { usageLimits: Schema.NullOr(opaque<ClaudeUsageLimits>()) },
	ChangedHostAuth: { auth: opaque<SessionHostAuth>() },
	ChangedLocalDaemonEnabled: { enabled: Schema.Boolean },
	ChangedVerifiedClaudePath: { path: Schema.NullOr(Schema.String) },
	ChangedTargetHostOnline: { isOnline: Schema.Boolean },
	ExpiredHostWait: {},
	ChangedAutoAdvanceTask: { read: opaque<AutoAdvanceTaskRead>() },
	ChangedUserSettings: { read: opaque<UserSettingsRead>() },
	ChangedIterateDialogSilenced: { silenced: Schema.Boolean },
	ChangedBypassNudgeSilenced: { silenced: Schema.Boolean },
	ChangedNudgeDismissed: { dismissed: Schema.Boolean },
	ChangedViewer: { viewer: opaque<ArtifactViewerFields>() },
	ChangedRightSidebarSize: { size: opaque<RightSidebarSizeSnapshot>() },
	ChangedStoredSidebar: { stored: opaque<SessionSidebarState | undefined>() },
	ChangedSelectedArtifact: { content: opaque<SelectedArtifactRead>() },
	ChangedSelectedArtifactImageUrl: { url: Schema.NullOr(Schema.String) },
	ChangedDbArtifacts: { artifacts: opaque<ReadonlyArray<SessionDbArtifact>>() },
	ChangedForceLegacyViewer: { force: Schema.Boolean },
	ChangedConfirmBeforeInterrupting: { confirm: Schema.Boolean },
	ChangedDismissedNextStep: { eventId: Schema.NullOr(Schema.String) },
	ChangedLastNextStepInViewport: { inViewport: Schema.Boolean },
	ChangedOldestApprovalInViewport: { inViewport: Schema.Boolean },
	ChangedSiblings: { read: opaque<SiblingRead>() },
	ChangedWorkspaceBaseDirectory: { baseDirectory: Schema.NullOr(Schema.String) },
	ReachedSmartEntryFrame: { effect: opaque<Effect.Effect<void>>() },
	// What the callbacks the consumers hold asked for
	ToggledTaskAssignment: { open: Schema.Boolean },
	ToggledMultiplayerPrompting: { open: Schema.Boolean },
	ToggledBypassDialog: { open: Schema.Boolean },
	ConfirmedBypassPermissions: { effect: opaque<Effect.Effect<void>>() },
	ToggledIterateDialog: { open: Schema.Boolean },
	OpenedToolModal: { event: opaque<ConversationEvent>() },
	ClosedToolModal: {},
	ChangedPendingInterruptIntent: { intent: Schema.NullOr(opaque<PendingInterruptIntent>()) },
	StartedContinueSubmit: { effect: opaque<Effect.Effect<void>>() },
	SettledContinueSubmit: {},
	ConfirmedInterrupt: { effect: opaque<Effect.Effect<void>>() },
	ChangedPendingScrollCommentId: { commentId: Schema.NullOr(Schema.String) },
	ChangedFork: { fork: opaque<ForkState>(), effect: opaque<Effect.Effect<void>>() },
	ConfirmedFork: { effect: opaque<Effect.Effect<boolean>>() },
	SettledFork: { forked: Schema.Boolean },
	ToggledLaunchModal: { open: Schema.Boolean },
	RequestedLaunchDaemon: { options: opaque<UseLaunchDaemonOptions>() },
	RequestedResetLaunchDaemon: {},
	AppliedLaunchDaemonEvent: { event: opaque<LaunchDaemonEvent>() },
})
type Message = typeof SessionDetailMessage.Type
const Msg = SessionDetailMessage

const SessionDetailProviderProps = Schema.Struct({
	sessionId: Schema.String,
	searchDiff: SearchDiffSchema,
	// `useSessionCommandPaletteActions` registers React icon components: the caller turns each action's icon data into one.
	paletteIcon: Schema.optional(opaque<(icon: PaletteIcon) => CommandPaletteAction['icon']>()),
})
type SessionDetailProviderProps = typeof SessionDetailProviderProps.Type

const ContinueSubmitCommand = Command.make(
	'app/session-detail/ContinueSubmit',
	{ args: { effect: opaque<Effect.Effect<void>>() } },
	({ effect }) => effect.pipe(Effect.as(Msg.SettledContinueSubmit())),
)

const ConfirmForkCommand = Command.make(
	'app/session-detail/ConfirmFork',
	{ args: { effect: opaque<Effect.Effect<boolean>>() } },
	({ effect }) => effect.pipe(Effect.map((forked) => Msg.SettledFork({ forked }))),
)

// `useLaunchDaemon(...).launch` after its guard: every output line as it happens.
const LaunchLocalDaemon = Command.make(
	'app/session-detail/LaunchLocalDaemon',
	{
		args: {
			options: opaque<UseLaunchDaemonOptions>(),
			verifiedClaudePath: Schema.NullOr(Schema.String),
		},
		stream: true,
	},
	({ options, verifiedClaudePath }) =>
		launchDaemon({ options, verifiedClaudePath }).pipe(
			Stream.map((event) => Msg.AppliedLaunchDaemonEvent({ event })),
		),
)

// The launch state, with the online signal of its target: the hook read it for the new host from scratch, so it is offline
// until the host is seen, and online while there is no target.
const launchPatch = (state: LaunchDaemonState) => ({
	launchDaemon: state,
	isTargetHostOnline: state.targetHostId === null,
})

const SessionDetailModel = Schema.Struct({
	refs: opaque<SessionRefs>(),
	sessionUiStore: SessionUiStoreSchema,
	authUserId: Schema.NullOr(Schema.String),
	userInfo: opaque<UserInfoState>(),
	sessionRead: opaque<SessionRead>(),
	eventsRead: opaque<EventsRead>(),
	approvalsRead: opaque<ApprovalsRead>(),
	queuedMessagesRead: opaque<QueuedMessagesRead>(),
	syncAuthReady: Schema.Boolean,
	multiplayerPromptingEnabled: Schema.Boolean,
	org: opaque<OrgMembersState>(),
	taskPermissions: opaque<TaskPermissions>(),
	now: Schema.Number,
	hostSnapshot: opaque<SessionHostSnapshot>(),
	usageLimits: Schema.NullOr(opaque<ClaudeUsageLimits>()),
	hostAuth: opaque<SessionHostAuth>(),
	localDaemonEnabled: Schema.Boolean,
	verifiedClaudePath: Schema.NullOr(Schema.String),
	launchDaemon: opaque<LaunchDaemonState>(),
	isTargetHostOnline: Schema.Boolean,
	launchModalOpen: Schema.Boolean,
	autoAdvanceTaskRead: opaque<AutoAdvanceTaskRead>(),
	userSettingsRead: opaque<UserSettingsRead>(),
	iterateDialogOpen: Schema.Boolean,
	iterateDialogSilenced: Schema.Boolean,
	bypassDialogOpen: Schema.Boolean,
	bypassNudgeSilenced: Schema.Boolean,
	nudgeDismissed: Schema.Boolean,
	viewer: opaque<ArtifactViewerFields>(),
	rightSidebarSize: opaque<RightSidebarSizeSnapshot>(),
	storedSidebar: opaque<SessionSidebarState | undefined>(),
	selectedArtifactContent: opaque<SelectedArtifactRead>(),
	selectedArtifactImageUrl: Schema.NullOr(Schema.String),
	dbArtifacts: opaque<ReadonlyArray<SessionDbArtifact>>(),
	forceLegacyViewer: Schema.Boolean,
	pendingScrollCommentId: Schema.NullOr(Schema.String),
	confirmBeforeInterrupting: Schema.Boolean,
	isSubmittingContinue: Schema.Boolean,
	pendingInterruptIntent: Schema.NullOr(opaque<PendingInterruptIntent>()),
	fork: opaque<ForkState>(),
	dismissedNextStepEventId: Schema.NullOr(Schema.String),
	lastNextStepEventInViewport: Schema.Boolean,
	oldestPendingApprovalInViewport: Schema.Boolean,
	siblingRead: opaque<SiblingRead>(),
	smartEntry: opaque<SmartEntryState>(),
	modalEvent: Schema.NullOr(opaque<ConversationEvent>()),
	isMultiplayerPromptingOpen: Schema.Boolean,
	isTaskAssignmentOpen: Schema.Boolean,
	workspaceBaseDirectory: Schema.NullOr(Schema.String),
})
type Model = typeof SessionDetailModel.Type

// `useSessionActions()` is memoised on what it read; so is this, per instance.
const sessionActionsOf = (model: Model) => {
	const cache = model.refs.actionsCache
	const key: ReadonlyArray<unknown> = [
		model.userInfo.dbOrganizationId,
		model.userInfo.userId,
		readBridge(SyncBridge),
		readBridge(SyncInternalBridge),
		readApi(),
	]
	const previous = cache.key
	if (cache.value !== null && previous !== null && key.every((item, index) => Object.is(item, previous[index]))) {
		return cache.value
	}
	const value = sessionActions(model.userInfo)
	cache.key = key
	cache.value = value
	return value
}

// Everything the hooks computed from what the Model holds. Pure, and memoised where React memoised.
const deriveOf = (model: Model, props: SessionDetailProviderProps) => {
	const { sessionId } = props
	const { memo } = model.refs
	const authUserId = model.authUserId ?? undefined
	const data = memo.data(
		model.sessionRead,
		model.eventsRead,
		model.approvalsRead,
		model.queuedMessagesRead,
		model.syncAuthReady,
		model.multiplayerPromptingEnabled,
		model.org,
		model.taskPermissions,
		authUserId,
		model.now,
	)
	const { session, conversation } = data
	const { events } = conversation

	// Feature hooks
	const currentTask = model.autoAdvanceTaskRead.data?.[0]
	const taskSettings = taskSettingsOf(currentTask, authUserId, model.userSettingsRead.data?.[0])
	const autoAdvanceConfig = autoAdvanceConfigOf(session, currentTask)
	const isAutoAdvanceEnabled = isAutoAdvanceEnabledOf(autoAdvanceConfig, taskSettings.settings)
	const terminalWorkingDirectory = terminalWorkingDirectoryOf({
		session,
		currentTask,
		isTaskOwner: taskSettings.isOwner,
		userWorkingDirectory: taskSettings.userWorkingDirectory,
	})
	const iterateSlashCommand = iterateSlashCommandOf(session)

	const hostStatus = sessionHostStatus({ snapshot: model.hostSnapshot, localDaemonEnabled: model.localDaemonEnabled })
	const launchView = launchDaemonView(model.launchDaemon, model.isTargetHostOnline)
	const launchRunning = isLaunchDaemonRunning(launchView)
	const launchCanLaunch = canLaunchDaemon({
		userId: model.hostAuth.userId,
		organizationId: model.hostAuth.organizationId,
		localDaemonEnabled: model.localDaemonEnabled,
		isRunning: launchRunning,
	})
	const canSendPromptToHost = data.canSendPrompt && !hostStatus.isHostOffline
	const canResolveApprovalForHost = data.canResolveApproval && !hostStatus.isHostOffline

	const bypassNudgeOpen = bypassNudgeOpenOf({
		session,
		approvals: data.approvals,
		silenced: model.bypassNudgeSilenced,
		dismissed: model.nudgeDismissed,
	})

	// Artifact panel
	const { viewer } = model
	const selectedArtifact = model.selectedArtifactContent.artifact
	const panelView = sessionArtifactPanelView({
		storedSidebar: model.storedSidebar,
		rightSidebarSize: model.rightSidebarSize,
		viewMode: viewer.viewMode,
		selectedArtifact,
		userId: authUserId,
	})
	const sessionArtifacts = memo.sessionArtifacts(model.dbArtifacts, events)
	const resolveCurrentArtifact = memo.resolveCurrentArtifact(sessionArtifacts, session?.working_directory)

	// Modal open state for disabling page hotkeys
	const isModalOpen =
		!!model.modalEvent ||
		model.bypassDialogOpen ||
		bypassNudgeOpen ||
		model.pendingInterruptIntent !== null ||
		viewer.isFullscreen ||
		model.isMultiplayerPromptingOpen ||
		model.isTaskAssignmentOpen ||
		model.launchModalOpen

	const selectedArtifactBelongsToSessionTask = !!session?.task_id && selectedArtifact?.task_id === session.task_id
	const artifactReviewSurfaceActive =
		selectedArtifactBelongsToSessionTask && (panelView.sidebarTab === 'artifacts' || viewer.isFullscreen)
	const selectedArtifactViewerMode = resolveArtifactViewerMode({
		artifactId: artifactReviewSurfaceActive ? viewer.selectedArtifactId : null,
		fileName: artifactReviewSurfaceActive ? selectedArtifact?.file_name : null,
		forceLegacyViewer: artifactReviewSurfaceActive && model.forceLegacyViewer,
		commentContext: {
			taskId: selectedArtifact?.task_id ?? session?.task_id,
			resourceOwnerUserId: selectedArtifact?.resource_owner_user_id,
			organizationId: model.userInfo.dbOrganizationId,
			userId: model.userInfo.userId,
		},
	})

	// Fork
	const userMessageCount = memo.userMessageCount(events)
	const forkableMessages = memo.forkableMessages(events)

	// Next step
	const lastNextStepEventId = lastNextStepEventIdOf(conversation.nextStepEventIds)
	const oldestPendingApprovalEventId = oldestPendingApprovalEventIdOf(conversation.pendingApprovalEventIds)
	const siblingSessionId = siblingSessionIdOf(model.siblingRead.data, autoAdvanceConfig.targetLabel)

	// Check if session is ready for input (includes failed to allow recovery from daemon shutdown)
	// Also includes needs_approval so user can press Cmd+Enter to enter denying mode
	const isReadyForInput =
		session?.status === 'ready_for_input' ||
		session?.status === 'needs_approval' ||
		session?.status === 'interrupted' ||
		session?.status === 'failed' ||
		session?.status === 'lost'
	const isRunning =
		session?.status === 'running' ||
		session?.status === 'launching' ||
		session?.status === 'waiting_for_usage_limit'

	return {
		sessionId,
		data,
		session,
		conversation,
		events,
		currentTask,
		taskSettings,
		autoAdvanceConfig,
		isAutoAdvanceEnabled,
		terminalWorkingDirectory,
		iterateSlashCommand,
		hostStatus,
		launchView,
		launchRunning,
		launchCanLaunch,
		canSendPromptToHost,
		canResolveApprovalForHost,
		bypassNudgeOpen,
		selectedArtifact,
		panelView,
		sessionArtifacts,
		resolveCurrentArtifact,
		isModalOpen,
		selectedArtifactViewerMode,
		canFork: canForkSession(session),
		userMessageCount,
		firstUserMessageId: memo.firstUserMessageId(events),
		forkableMessages,
		forkedFromMessage: forkedFromMessageOf(model.fork, forkableMessages),
		lastNextStepEventId,
		oldestPendingApprovalEventId,
		siblingSessionId,
		lastNextStepSuggestion: lastNextStepSuggestionOf(events, lastNextStepEventId) ?? null,
		nextStepVisible: nextStepVisibleOf({
			session,
			lastNextStepEventId,
			dismissedNextStepEventId: model.dismissedNextStepEventId,
			lastNextStepEventInViewport: model.lastNextStepEventInViewport,
			isAutoAdvanceEnabled,
			siblingSessionId,
		}),
		isReadyForInput,
		isRunning,
	}
}
type Derived = ReturnType<typeof deriveOf>

// The state `useSessionDetailState` returned, with every callback a message to this owner or an Effect it runs. The callbacks
// close over the render that made them, as the hooks' `useCallback`s did.
const stateOf = (model: Model, props: SessionDetailProviderProps, d: Derived) => {
	const { sessionId } = props
	const { refs } = model
	const { session, conversation, events } = d
	const authUserId = model.authUserId ?? undefined
	const send = (message: Message) => {
		refs.outbox.send?.(message)
	}
	const run = (effect: Effect.Effect<void>) => send(Msg.RequestedEffect({ effect }))
	const getEditor = () => refs.continueEditor.current?.editor
	const sessionActionsValue: SessionActionsValue = {
		...sessionActionsOf(model),
		launchProjectSession: (params) =>
			Effect.runPromise(launchProjectSession(model.userInfo, params).pipe(Effect.asVoid)),
		// The dialog is a React node the hook drew; no session detail consumer draws it.
		repositorySourceSetupDialog: null,
	}
	const viewerStore = useArtifactViewerStore.getState()

	const handleOpenFile = (filePath: string) => {
		if (!session?.working_directory) {
			return
		}
		void openFileInEditor({
			filePath,
			workingDir: session.working_directory,
			workspaceBaseDir: model.workspaceBaseDirectory ?? undefined,
		})
	}
	const handleCopyFilePath = (filePath: string) => {
		if (!session?.working_directory) {
			return
		}
		void copyFilePath({
			filePath,
			workingDir: session.working_directory,
			workspaceBaseDir: model.workspaceBaseDirectory ?? undefined,
		})
	}
	const handleRequestModal = (event: ConversationEvent) => send(Msg.OpenedToolModal({ event }))

	// A single navigation controller serves both send/scroll commands and the keyboard child.
	const navigation = makeConversationNavigationController(
		{
			events,
			rootEvents: conversation.rootEvents,
			agentGroups: conversation.agentGroups,
			getExpandedAgents: readExpandedAgentsFromStore,
			onToggleAgentGroup: (id) => run(toggleAgentGroup(id)),
			onRequestModal: handleRequestModal,
			onOpenFile: handleOpenFile,
			toolResultsByKey: conversation.toolResultsByKey,
			virtualizerRef: refs.virtualizer,
			visibleItemsRef: refs.visibleItems,
		},
		refs.navigationState,
	)
	const { setFocusedEventId, jumpToBottom } = navigation

	const archiveTask = {
		isTaskAssignmentOpen: model.isTaskAssignmentOpen,
		setIsTaskAssignmentOpen: (value: SetStateAction<boolean>) =>
			send(Msg.ToggledTaskAssignment({ open: settled(value, model.isTaskAssignmentOpen) })),
		handleToggleArchive: () =>
			run(toggleSessionArchiveEffect({ session, archiveSession: sessionActionsValue.archiveSession })),
	}

	const host = {
		...d.hostStatus,
		usageLimits: model.usageLimits,
		launchDaemon: {
			state: d.launchView,
			launch: () => {
				send(Msg.RequestedLaunchDaemon({ options: launchDaemonOptions(model.hostAuth) }))
				return Promise.resolve()
			},
			reset: () => send(Msg.RequestedResetLaunchDaemon()),
			canLaunch: d.launchCanLaunch,
			isRunning: d.launchRunning,
		},
		launchModalOpen: model.launchModalOpen,
		setLaunchModalOpen: (value: SetStateAction<boolean>) =>
			send(Msg.ToggledLaunchModal({ open: settled(value, model.launchModalOpen) })),
	}

	const permissionControls = {
		bypassDialogOpen: model.bypassDialogOpen,
		setBypassDialogOpen: (value: SetStateAction<boolean>) =>
			send(Msg.ToggledBypassDialog({ open: settled(value, model.bypassDialogOpen) })),
		bypassNudgeOpen: d.bypassNudgeOpen,
		dismissBypassNudge: () => run(dismissNudge(sessionId)),
		setBypassNudgeSilenced: (silenced: boolean) => run(setBypassNudgeSilenced(silenced)),
		handleBypassPermissions: () => {
			const toggle = bypassToggleOf(session)
			if (!session || toggle === 'ignore') {
				return
			}
			if (toggle === 'disable') {
				run(disableBypassPermissions({ sessionActions: sessionActionsValue, session }))
				return
			}
			send(Msg.ToggledBypassDialog({ open: true }))
		},
		handleBypassConfirm: (_: number | null) => {
			if (!session) {
				return
			}
			send(
				Msg.ConfirmedBypassPermissions({
					effect: confirmBypassPermissions({ sessionActions: sessionActionsValue, session }),
				}),
			)
		},
		handlePermissionModeChange: (mode: PermissionsModeNoBypass) => {
			if (!session) {
				return
			}
			run(changePermissionMode({ sessionActions: sessionActionsValue, session, mode }))
		},
		handleAutoAcceptToggle: () => {
			if (!session) {
				return
			}
			run(
				changePermissionMode({
					sessionActions: sessionActionsValue,
					session,
					mode: autoAcceptToggleModeOf(session),
				}),
			)
		},
	}

	const iterateInput = {
		iterateSlashCommand: d.iterateSlashCommand,
		session,
		readPendingText: () => getEditor()?.getText(),
	}
	const autoAdvance = {
		currentTask: d.currentTask,
		terminalWorkingDirectory: d.terminalWorkingDirectory,
		autoAdvanceConfig: d.autoAdvanceConfig,
		isAutoAdvanceEnabled: d.isAutoAdvanceEnabled,
		iterateSlashCommand: d.iterateSlashCommand,
		handleAutoAdvanceToggle: () =>
			run(
				toggleAutoAdvanceEffect({
					session,
					currentTask: d.currentTask,
					config: d.autoAdvanceConfig,
					taskSettings: d.taskSettings.settings,
					userId: authUserId,
					userSettings: model.userSettingsRead.data?.[0],
				}),
			),
		iterateDialogOpen: model.iterateDialogOpen,
		setIterateDialogOpen: (value: SetStateAction<boolean>) =>
			send(Msg.ToggledIterateDialog({ open: settled(value, model.iterateDialogOpen) })),
		iterateDialogSilenced: model.iterateDialogSilenced,
		setIterateDialogSilenced: (value: SetStateAction<boolean>) =>
			run(setIterateDialogSilenced(settled(value, model.iterateDialogSilenced))),
		handleIterateInNewSession: () => {
			const request = iterateRequestOf({
				iterateSlashCommand: d.iterateSlashCommand,
				session,
				iterateDialogSilenced: model.iterateDialogSilenced,
			})
			if (request === 'navigate') {
				run(navigateToIterateDraftEffect(iterateInput))
			} else if (request === 'open-dialog') {
				send(Msg.ToggledIterateDialog({ open: true }))
			}
		},
		handleIterateConfirm: () => run(navigateToIterateDraftEffect(iterateInput)),
	}

	// The sidebar's resize reports must be ignored while the resize this callback asked for settles, as the hook's ref did.
	const applying = (effect: Effect.Effect<void>): Effect.Effect<void> =>
		Effect.sync(() => {
			if (refs.sidebarPanel.current !== null) {
				refs.isApplyingStoredSidebarSize.current = true
			}
		}).pipe(
			Effect.andThen(effect),
			Effect.ensuring(
				Effect.sync(() => {
					refs.isApplyingStoredSidebarSize.current = false
				}),
			),
		)
	const { panelView } = d
	const { viewer } = model
	const artifactPanel = {
		presentationHandleRef: refs.presentationHandle,
		openFullscreen: () => run(changeFullscreen(refs.presentationHandle.current, true)),
		selectedArtifactId: viewer.selectedArtifactId,
		setSelectedArtifactId: viewerStore.setSelectedArtifactId,
		selectedArtifact: d.selectedArtifact,
		selectedArtifactImageUrl: model.selectedArtifactImageUrl,
		effectiveViewMode: panelView.effectiveViewMode,
		setViewMode: viewerStore.setViewMode,
		isArtifactOwner: panelView.isArtifactOwner,
		isArtifactFullscreen: viewer.isFullscreen,
		closeFullscreen: () => run(changeFullscreen(refs.presentationHandle.current, false)),
		toggleFullscreen: () => run(changeFullscreen(refs.presentationHandle.current)),
		isFullscreenModalOpen: viewer.isFullscreenModalOpen,
		openFullscreenModal: viewerStore.openFullscreenModal,
		setFullscreenModalOpen: viewerStore.setFullscreenModalOpen,
		sidebarTab: panelView.sidebarTab,
		rightSidebarMode: panelView.rightSidebarMode,
		setSidebarTab: (nextTab: SidebarTab) => run(setSessionSidebarTab(sessionId, panelView.sidebarState, nextTab)),
		hasStoredSidebarState: panelView.hasStoredSidebarState,
		isSidebarCollapsed: panelView.isSidebarCollapsed,
		savedArtifactId: panelView.savedArtifactId,
		sidebarPanelRef: refs.sidebarPanel,
		rightSidebarDefaultLayout: panelView.rightSidebarDefaultLayout,
		handleRightSidebarResize: (sizePercent: number) =>
			run(
				onRightSidebarResize({
					isApplyingStoredSidebarSize: refs.isApplyingStoredSidebarSize.current,
					rightSidebarMode: panelView.rightSidebarMode,
					sizePercent,
				}),
			),
		collapseSidebar: () => run(collapseSidebar(sessionId, panelView.sidebarState, refs.sidebarPanel.current)),
		expandSidebar: () => run(applying(expandSidebar(refs.sidebarPanel.current, panelView.rightSidebarMode))),
		resizeRightSidebarToMode: (mode: RightSidebarMode, options?: { skipIfCollapsed?: boolean }) =>
			run(applying(resizeRightSidebarToMode(refs.sidebarPanel.current, mode, options))),
		handleArtifactClick: (artifactId: string) =>
			run(applying(openArtifactInPanel({ sessionId, artifactId, panel: refs.sidebarPanel.current }))),
		handleArtifactPanelClose: () =>
			run(
				applying(
					closeArtifactPanel({
						sessionId,
						sidebarState: panelView.sidebarState,
						panel: refs.sidebarPanel.current,
					}),
				),
			),
		handleRestoreSelectedArtifact: () =>
			run(restoreSelectedArtifact(viewer.selectedArtifactId, d.selectedArtifact)),
		handleSidebarTabChange: (nextTab: SidebarTab) =>
			run(
				applying(
					changeSidebarTab({
						sessionId,
						sidebarState: panelView.sidebarState,
						nextTab,
						panel: refs.sidebarPanel.current,
					}),
				),
			),
		// The deep link's comment scroll is the owner's state; the artifact opens through the sidebar's own Effects.
		applyDeepLinkArtifact: (artifactId: string, commentId: string | undefined, fullscreen?: boolean) => {
			run(
				applying(
					applyDeepLinkArtifact({
						sessionId,
						artifactId,
						fullscreen,
						panel: refs.sidebarPanel.current,
						presentationHandle: refs.presentationHandle.current,
					}),
				),
			)
			if (commentId) {
				send(Msg.ChangedPendingScrollCommentId({ commentId }))
			}
		},
		pendingScrollCommentId: model.pendingScrollCommentId,
		setPendingScrollCommentId: (value: SetStateAction<string | null>) =>
			send(Msg.ChangedPendingScrollCommentId({ commentId: settled(value, model.pendingScrollCommentId) })),
		sessionArtifacts: d.sessionArtifacts,
		resolveCurrentArtifact: d.resolveCurrentArtifact,
	}

	const sendControls = {
		isSubmittingContinue: model.isSubmittingContinue,
		handleContinueSubmit: (params: SessionSubmitParams) => {
			if (session) {
				send(
					Msg.StartedContinueSubmit({
						effect: continueSubmit({ session, sessionActions: sessionActionsValue, jumpToBottom, params }),
					}),
				)
			}
			return Promise.resolve()
		},
		handleInterrupt: (message?: string) => {
			run(interruptSession({ session, sessionActions: sessionActionsValue, jumpToBottom, message }))
			return Promise.resolve()
		},
		// Returns false to signal ContinueSessionInput to preserve editor text.
		handleInterruptWithConfirmation: (message?: string): boolean | undefined => {
			const gate = interruptGateOf({
				message,
				runningSubAgents: conversation.runningSubAgents,
				confirmBeforeInterruptingSubAgents: model.confirmBeforeInterrupting,
			})
			if (gate === 'confirm') {
				send(Msg.ChangedPendingInterruptIntent({ intent: { kind: 'editor_interrupt_and_send' } }))
			} else if (gate === 'interrupt-and-send' && message !== undefined) {
				run(interruptAndSendMessage({ sessionId, message, getEditor, jumpToBottom }))
			} else {
				run(interruptSession({ session, sessionActions: sessionActionsValue, jumpToBottom, message }))
			}
			return interruptKeepsEditorText(gate)
		},
		handleInterruptConfirm: () =>
			send(
				Msg.ConfirmedInterrupt({
					effect: interruptConfirm({
						intent: model.pendingInterruptIntent,
						sessionId,
						sessionActions: sessionActionsValue,
						getEditor,
						jumpToBottom,
					}),
				}),
			),
		handleInterruptCancel: () => send(Msg.ChangedPendingInterruptIntent({ intent: null })),
		handleSendNow: (messageId: string) => {
			const gate = sendNowGateOf({
				runningSubAgents: conversation.runningSubAgents,
				confirmBeforeInterruptingSubAgents: model.confirmBeforeInterrupting,
			})
			if (gate === 'confirm') {
				send(
					Msg.ChangedPendingInterruptIntent({
						intent: { kind: 'queued_send_now', queuedMessageId: messageId },
					}),
				)
			} else {
				run(
					sendQueuedMessageNow({
						sessionActions: sessionActionsValue,
						sessionId,
						queuedMessageId: messageId,
					}),
				)
			}
		},
	}

	const applyFork = (transition: { readonly state: ForkState; readonly effect: Effect.Effect<void> }) =>
		send(Msg.ChangedFork({ fork: transition.state, effect: transition.effect }))
	const fork = {
		canFork: d.canFork,
		forkContent: model.fork.forkContent,
		setForkContent: (value: SetStateAction<ForkState['forkContent']>) =>
			send(
				Msg.ChangedFork({
					fork: withForkContent(model.fork, settled(value, model.fork.forkContent)),
					effect: Effect.void,
				}),
			),
		isForkMode: model.fork.isForkMode,
		showForkSelector: model.fork.showForkSelector,
		selectedForkEventId: model.fork.selectedForkEventId,
		archiveOnFork: model.fork.archiveOnFork,
		setArchiveOnFork: (value: SetStateAction<boolean>) =>
			send(
				Msg.ChangedFork({
					fork: withArchiveOnFork(model.fork, settled(value, model.fork.archiveOnFork)),
					effect: Effect.void,
				}),
			),
		userMessageCount: d.userMessageCount,
		firstUserMessageId: d.firstUserMessageId,
		forkableMessages: d.forkableMessages,
		forkedFromMessage: d.forkedFromMessage,
		handleForkConfirm: (text: string) =>
			send(
				Msg.ConfirmedFork({
					effect: forkConfirm({
						state: model.fork,
						text,
						session,
						sessionId,
						forkSession: (input: ForkSessionInput) => sessionActionsValue.forkSession(input),
					}),
				}),
			),
		handleForkCancel: () => send(Msg.ChangedFork({ fork: cancelFork(model.fork), effect: Effect.void })),
		handleEnterForkMode: () => {
			const transition = enterForkMode({
				state: model.fork,
				canFork: d.canFork,
				userMessageCount: d.userMessageCount,
				forkableMessages: d.forkableMessages,
				selectedArtifactId: viewer.selectedArtifactId,
				closeArtifactPanel: applying(
					closeArtifactPanel({
						sessionId,
						sidebarState: panelView.sidebarState,
						panel: refs.sidebarPanel.current,
					}),
				),
				getEditor,
			})
			if (transition !== null) {
				applyFork(transition)
			}
		},
		handleForkFromMessage: (eventId: string) =>
			applyFork(forkFromMessage({ state: model.fork, eventId, forkableMessages: d.forkableMessages, getEditor })),
		handleForkSelectEvent: (eventId: string) =>
			applyFork(forkSelectEvent({ state: model.fork, eventId, forkableMessages: d.forkableMessages, getEditor })),
		handleForkSelectionConfirm: () => run(forkSelectionConfirm(getEditor)),
	}

	const scrollInput = { virtualizerRef: refs.virtualizer, virtualItemsRef: refs.virtualItems }
	const nextStep = {
		lastNextStepEventId: d.lastNextStepEventId,
		dismissedNextStepEventId: model.dismissedNextStepEventId,
		lastNextStepSuggestion: d.lastNextStepSuggestion,
		lastNextStepEventInViewport: model.lastNextStepEventInViewport,
		scrollToNextStepEvent: (eventId: string) => run(scrollToEventEffect({ eventId, ...scrollInput })),
		handleScrollToNextStep: () =>
			run(scrollToNextStepEffect({ lastNextStepEventId: d.lastNextStepEventId, ...scrollInput })),
		oldestPendingApprovalEventId: d.oldestPendingApprovalEventId,
		oldestPendingApprovalInViewport: model.oldestPendingApprovalInViewport,
		scrollToPendingApprovalEvent: (eventId: string) => run(scrollToEventEffect({ eventId, ...scrollInput })),
		handleScrollToPendingApproval: () =>
			run(
				scrollToPendingApprovalEffect({
					oldestPendingApprovalEventId: d.oldestPendingApprovalEventId,
					...scrollInput,
				}),
			),
		handleRowProceedToNextStep: (
			_eventId: string,
			suggestion: Parameters<typeof proceedToNextStepEffect>[0]['suggestion'],
		) => run(proceedToNextStepEffect({ session, suggestion, lastNextStepEventId: d.lastNextStepEventId })),
		siblingSessionId: d.siblingSessionId,
		handleNavigateToSibling: () => run(navigateToSiblingEffect(d.siblingSessionId)),
		nextStepVisible: d.nextStepVisible,
	}

	const handleSubmitWithApprovalCheck = (params: SessionSubmitParams) => {
		if (!conversation.hasPendingApprovals) {
			void sendControls.handleContinueSubmit(params)
			return
		}
		// Pending approvals enter denying mode instead of submitting.
		run(
			submitWithApprovalCheck({
				events,
				hasPendingApprovals: true,
				setFocusedEventId,
				handleContinueSubmit: () => Effect.void,
				params,
			}),
		)
	}

	const modalResult = model.modalEvent?.toolId
		? (conversation.toolResultsByKey[model.modalEvent.toolId] ?? null)
		: null

	const state = {
		sessionId,
		session,
		conversation: { ...conversation, toggleAgentGroup: (id: string) => run(toggleAgentGroup(id)) },
		isSessionLoading: d.data.isSessionLoading,
		isSessionReady: d.data.isSessionReady,
		hasTaskEditPermission: d.data.hasTaskEditPermission,
		accessLevel: d.data.accessLevel,
		canManageSession: d.data.canManageSession,
		canSendPrompt: d.data.canSendPrompt,
		canSendPromptToHost: d.canSendPromptToHost,
		canResolveApproval: d.canResolveApprovalForHost,
		isRunning: d.isRunning,
		isReadyForInput: d.isReadyForInput,
		isModalOpen: d.isModalOpen,
		sessionActions: sessionActionsValue,
		host,
		archiveTask,
		autoAdvance,
		permissionControls,
		artifactPanel,
		selectedArtifactViewerMode: d.selectedArtifactViewerMode,
		sendControls,
		fork,
		nextStep,
		setFocusedEventId,
		jumpToBottom,
		continueEditorRef: refs.continueEditor,
		virtualizerRef: refs.virtualizer,
		virtualItemsRef: refs.virtualItems,
		scrollContainerRef: refs.scrollContainer,
		visibleEventIndexRef: refs.visibleEventIndex,
		visibleItemCountRef: refs.visibleItemCount,
		visibleItemsRef: refs.visibleItems,
		modalEvent: model.modalEvent,
		modalResult,
		closeToolModal: () => send(Msg.ClosedToolModal()),
		pendingInterruptIntent: model.pendingInterruptIntent,
		closeInterruptDialog: () => send(Msg.ChangedPendingInterruptIntent({ intent: null })),
		setIsEditorFocused: useFocusStore.getState().setIsEditorFocused,
		isMultiplayerPromptingOpen: model.isMultiplayerPromptingOpen,
		setIsMultiplayerPromptingOpen: (value: SetStateAction<boolean>) =>
			send(Msg.ToggledMultiplayerPrompting({ open: settled(value, model.isMultiplayerPromptingOpen) })),
		handleCopy: (content: string) => run(copyEffect(content)),
		handleOpenFile,
		handleCopyFilePath,
		handleRequestModal,
		handleSubmitWithApprovalCheck,
	}
	return { state, navigation }
}

/** The context value before `session` is narrowed: what the bindings children read. */
export type SessionDetailBindingState = ReturnType<typeof stateOf>['state']
/** Context value with `session` narrowed: children only render once the session row exists. */
export type SessionDetailContextValue = Omit<SessionDetailBindingState, 'session'> & {
	session: SessionDetailSession
}

const makeRefs = (): SessionRefs => ({
	continueEditor: { current: null },
	virtualizer: { current: null },
	visibleEventIndex: { current: new Map() },
	visibleItemCount: { current: 0 },
	visibleItems: { current: [] },
	virtualItems: { current: null },
	scrollContainer: { current: null },
	presentationHandle: { current: null },
	sidebarPanel: { current: null },
	isApplyingStoredSidebarSize: { current: false },
	navigationState: makeConversationNavigationState([]),
	outbox: makeOutbox<Message>(),
	actionsCache: { key: null, value: null },
	memo: makeMemo(),
})

const LOADING_LABEL = 'Loading session…'

// Owns data and feature hooks for the session detail page and shares them (`SessionDetailContextProvider`), so the panels
// under the route read what they need instead of receiving it as props. Keyboard and palette registrations are separate
// children, so their subscriptions do not republish this owner's data.
const SessionDetailProviderForSession = Html.component({
	name: 'SessionDetailProviderForSession',
	props: SessionDetailProviderProps,
	model: SessionDetailModel,
	message: SessionDetailMessage,
	restore: false,
}).make({
	init: ($) => {
		const { sessionId } = $.props
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : null
		const settings = useSettingsStore.getState()
		const artifactViewer = useArtifactViewerStore.getState()
		const internal = hasBridge(SyncInternalBridge) ? readBridge(SyncInternalBridge) : null
		const authUserId = auth?.user?.id ?? null
		return $.set({
			refs: makeRefs(),
			sessionUiStore: createSessionUiStore(),
			authUserId,
			userInfo: {
				dbOrganizationId: undefined,
				userId: undefined,
				commitTrackingEnabled: false,
				prTrackingEnabled: false,
				isLoading: true,
			},
			sessionRead: pendingRead(noLiveQueryRead()),
			eventsRead: pendingRead(noLiveQueryRead()),
			approvalsRead: pendingRead(noLiveQueryRead()),
			queuedMessagesRead: noLiveQueryRead(),
			syncAuthReady: internal?.syncAuthReady ?? false,
			multiplayerPromptingEnabled: settings.orgSettings.multiplayerPromptingEnabled,
			org: { membersMap: new Map(), isLoading: true },
			taskPermissions: taskPermissionsOf(undefined, undefined, undefined, undefined),
			now: Date.now(),
			hostSnapshot: { state: null, isLocal: false, hostLabel: null, shortHostId: null },
			usageLimits: null,
			hostAuth: { userId: authUserId, organizationId: auth?.organizationId ?? null },
			localDaemonEnabled: settings.localDaemonEnabled,
			verifiedClaudePath: null,
			launchDaemon: createInitialLaunchDaemonState(),
			isTargetHostOnline: true,
			launchModalOpen: false,
			autoAdvanceTaskRead: noLiveQueryRead(),
			userSettingsRead: noLiveQueryRead(),
			iterateDialogOpen: false,
			iterateDialogSilenced: false,
			bypassDialogOpen: false,
			bypassNudgeSilenced: settings.bypassNudgeSilenced,
			nudgeDismissed: readNudgeDismissed(sessionId),
			viewer: {
				selectedArtifactId: artifactViewer.selectedArtifactId,
				viewMode: artifactViewer.viewMode,
				isFullscreen: artifactViewer.isFullscreen,
				isFullscreenModalOpen: artifactViewer.isFullscreenModalOpen,
			},
			rightSidebarSize: useRightSidebarSizeStore.getState(),
			storedSidebar: undefined,
			selectedArtifactContent: { artifact: null, isLoading: false },
			selectedArtifactImageUrl: null,
			dbArtifacts: NO_ROWS,
			forceLegacyViewer: false,
			pendingScrollCommentId: null,
			confirmBeforeInterrupting: settings.confirmBeforeInterruptingSubAgents,
			isSubmittingContinue: false,
			pendingInterruptIntent: null,
			fork: initialForkState,
			dismissedNextStepEventId: null,
			lastNextStepEventInViewport: false,
			oldestPendingApprovalInViewport: false,
			siblingRead: noLiveQueryRead(),
			smartEntry: initSmartEntry(sessionId),
			modalEvent: null,
			isMultiplayerPromptingOpen: false,
			isTaskAssignmentOpen: false,
			workspaceBaseDirectory: null,
		}).run(
			// `useRecordNavigationVisit` and `useMarkSessionRead`: once per session, as the provider is keyed on it.
			RunProviderEffect.make({
				effect: Effect.sync(() => {
					useNavigationHistoryStore.getState().recordVisit(sessionId, 'session')
				}).pipe(Effect.andThen(markSessionRead(sessionId))),
			}),
		)
	},
	update: {
		RequestedEffect: ($, { effect }) => $.run(RunProviderEffect.make({ effect })),
		ChangedAuthUserId: ($, { userId }) => $.evolve({ authUserId: userId }),
		ChangedUserInfo: ($, { info }) => $.evolve({ userInfo: info }),
		ChangedSession: ($, { read }) => $.evolve({ sessionRead: read }),
		ChangedEvents: ($, { read }) => $.evolve({ eventsRead: read }),
		ChangedApprovals: ($, { read }) => $.evolve({ approvalsRead: read }),
		ChangedQueuedMessages: ($, { read }) => $.evolve({ queuedMessagesRead: read }),
		ChangedSyncAuthReady: ($, { ready }) => $.evolve({ syncAuthReady: ready }),
		ChangedMultiplayerPromptingEnabled: ($, { enabled }) => $.evolve({ multiplayerPromptingEnabled: enabled }),
		ChangedOrgMembers: ($, { org }) => $.evolve({ org }),
		ChangedTaskPermissions: ($, { permissions }) => $.evolve({ taskPermissions: permissions }),
		// The clock ticks every second; the page only changes when the multiplayer window opens or closes for this user.
		Ticked: ($, { now }) => {
			const { model } = $
			const session = model.sessionRead.data?.[0]
			const userId = model.authUserId ?? undefined
			const permission = model.taskPermissions.effectivePermission
			const before = sessionPermissionsOf(
				session,
				userId,
				permission,
				model.multiplayerPromptingEnabled,
				model.now,
			)
			const after = sessionPermissionsOf(session, userId, permission, model.multiplayerPromptingEnabled, now)
			const same =
				before.accessLevel === after.accessLevel &&
				before.canManageSession === after.canManageSession &&
				before.canSendPrompt === after.canSendPrompt &&
				before.canResolveApproval === after.canResolveApproval
			return same ? model : $.evolve({ now })
		},
		ChangedHostSnapshot: ($, { snapshot }) => $.evolve({ hostSnapshot: snapshot }),
		ChangedHostUsageLimits: ($, { usageLimits }) => $.evolve({ usageLimits }),
		ChangedHostAuth: ($, { auth }) => $.evolve({ hostAuth: auth }),
		ChangedLocalDaemonEnabled: ($, { enabled }) => $.evolve({ localDaemonEnabled: enabled }),
		ChangedVerifiedClaudePath: ($, { path }) => $.evolve({ verifiedClaudePath: path }),
		ChangedTargetHostOnline: ($, { isOnline }) => $.evolve({ isTargetHostOnline: isOnline }),
		ExpiredHostWait: ($) => $.evolve({ launchDaemon: expireHostWait }),
		ChangedAutoAdvanceTask: ($, { read }) => $.evolve({ autoAdvanceTaskRead: read }),
		ChangedUserSettings: ($, { read }) => $.evolve({ userSettingsRead: read }),
		ChangedIterateDialogSilenced: ($, { silenced }) => $.evolve({ iterateDialogSilenced: silenced }),
		ChangedBypassNudgeSilenced: ($, { silenced }) => $.evolve({ bypassNudgeSilenced: silenced }),
		ChangedNudgeDismissed: ($, { dismissed }) => $.evolve({ nudgeDismissed: dismissed }),
		ChangedViewer: ($, { viewer }) => $.evolve({ viewer }),
		ChangedRightSidebarSize: ($, { size }) => $.evolve({ rightSidebarSize: size }),
		ChangedStoredSidebar: ($, { stored }) => $.evolve({ storedSidebar: stored }),
		ChangedSelectedArtifact: ($, { content }) => $.evolve({ selectedArtifactContent: content }),
		ChangedSelectedArtifactImageUrl: ($, { url }) => $.evolve({ selectedArtifactImageUrl: url }),
		ChangedDbArtifacts: ($, { artifacts }) => $.evolve({ dbArtifacts: artifacts }),
		ChangedForceLegacyViewer: ($, { force }) => $.evolve({ forceLegacyViewer: force }),
		ChangedConfirmBeforeInterrupting: ($, { confirm }) => $.evolve({ confirmBeforeInterrupting: confirm }),
		ChangedDismissedNextStep: ($, { eventId }) => $.evolve({ dismissedNextStepEventId: eventId }),
		ChangedLastNextStepInViewport: ($, { inViewport }) => $.evolve({ lastNextStepEventInViewport: inViewport }),
		ChangedOldestApprovalInViewport: ($, { inViewport }) =>
			$.evolve({ oldestPendingApprovalInViewport: inViewport }),
		ChangedSiblings: ($, { read }) => $.evolve({ siblingRead: read }),
		ChangedWorkspaceBaseDirectory: ($, { baseDirectory }) => $.evolve({ workspaceBaseDirectory: baseDirectory }),
		ReachedSmartEntryFrame: ($, { effect }) =>
			$.evolve({ smartEntry: firedSmartEntry }).run(RunProviderEffect.make({ effect })),
		ToggledTaskAssignment: ($, { open }) => $.evolve({ isTaskAssignmentOpen: open }),
		ToggledMultiplayerPrompting: ($, { open }) => $.evolve({ isMultiplayerPromptingOpen: open }),
		ToggledBypassDialog: ($, { open }) => $.evolve({ bypassDialogOpen: open }),
		// The dialog closes as the request goes out; the red ShieldOff icon is the feedback.
		ConfirmedBypassPermissions: ($, { effect }) =>
			$.evolve({ bypassDialogOpen: false }).run(RunProviderEffect.make({ effect })),
		ToggledIterateDialog: ($, { open }) => $.evolve({ iterateDialogOpen: open }),
		OpenedToolModal: ($, { event }) => $.evolve({ modalEvent: event }),
		ClosedToolModal: ($) => $.evolve({ modalEvent: null }),
		ChangedPendingInterruptIntent: ($, { intent }) => $.evolve({ pendingInterruptIntent: intent }),
		StartedContinueSubmit: ($, { effect }) =>
			$.evolve({ isSubmittingContinue: true }).run(ContinueSubmitCommand.make({ effect })),
		SettledContinueSubmit: ($) => $.evolve({ isSubmittingContinue: false }),
		ConfirmedInterrupt: ($, { effect }) =>
			$.evolve({ pendingInterruptIntent: null }).run(RunProviderEffect.make({ effect })),
		ChangedPendingScrollCommentId: ($, { commentId }) => $.evolve({ pendingScrollCommentId: commentId }),
		ChangedFork: ($, { fork, effect }) => $.evolve({ fork }).run(RunProviderEffect.make({ effect })),
		ConfirmedFork: ($, { effect }) => $.run(ConfirmForkCommand.make({ effect })),
		SettledFork: ($, { forked }) => (forked ? $.evolve({ fork: cancelFork }) : $.model),
		ToggledLaunchModal: ($, { open }) => $.evolve({ launchModalOpen: open }),
		RequestedLaunchDaemon: ($, { options }) => {
			const { model } = $
			const running = isLaunchDaemonRunning(launchDaemonView(model.launchDaemon, model.isTargetHostOnline))
			const canLaunch = canLaunchDaemon({
				userId: model.hostAuth.userId,
				organizationId: model.hostAuth.organizationId,
				localDaemonEnabled: model.localDaemonEnabled,
				isRunning: running,
			})
			if (!canLaunch) {
				return model
			}
			return $.evolve(launchPatch(beginLaunch(model.launchDaemon))).run(
				LaunchLocalDaemon.make({ options, verifiedClaudePath: model.verifiedClaudePath }),
			)
		},
		RequestedResetLaunchDaemon: ($) => $.evolve(launchPatch(createInitialLaunchDaemonState())),
		AppliedLaunchDaemonEvent: ($, { event }) =>
			$.evolve(launchPatch(applyLaunchEvent($.model.launchDaemon, event))),
	},
	subscriptions: ({ props, model }) => {
		const { sessionId } = props
		const d = deriveOf(model, props)
		const { session, data } = d
		const { refs } = model
		const taskId = session?.task_id ?? null
		const authUserId = model.authUserId ?? null
		const permissionTask = taskForPermissionCheckOf(session)
		const expiresAt = session?.multiplayer_prompting_expires_at
		const { lastNextStepEventId, oldestPendingApprovalEventId } = d
		const selectedArtifactId = model.viewer.selectedArtifactId
		const hostId = session?.host_id ?? null
		const sessionOrganizationId = session?.organization_id ?? null
		const createdBy = session?.created_by ?? null
		const smartEntryWaiting = smartEntryReady(model.smartEntry, {
			hasEvents: d.conversation.rootEvents.length > 0,
			isSessionReady: data.isSessionReady,
			isSessionLoading: data.isSessionLoading,
			approvalsReady: data.approvalsReady,
		})
		return [
			Subscription.make('outbox', outboxStream(refs.outbox)),
			Subscription.make(
				'auth-user',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => Msg.ChangedAuthUserId({ userId })),
				),
			),
			Subscription.make('user-info', userInfoStream().pipe(Stream.map((info) => Msg.ChangedUserInfo({ info })))),
			Subscription.make('session', [sessionId], ([id]) =>
				sessionDetailSessionStream(id).pipe(Stream.map((read) => Msg.ChangedSession({ read }))),
			),
			Subscription.make('events', [sessionId], ([id]) =>
				sessionDetailEventsStream(id).pipe(Stream.map((read) => Msg.ChangedEvents({ read }))),
			),
			Subscription.make('approvals', [sessionId], ([id]) =>
				sessionDetailApprovalsStream(id).pipe(Stream.map((read) => Msg.ChangedApprovals({ read }))),
			),
			Subscription.make('queued-messages', [sessionId], ([id]) =>
				sessionDetailQueuedMessagesStream(id).pipe(Stream.map((read) => Msg.ChangedQueuedMessages({ read }))),
			),
			Subscription.make(
				'sync-auth-ready',
				syncAuthReadyStream().pipe(Stream.map((ready) => Msg.ChangedSyncAuthReady({ ready }))),
			),
			Subscription.make(
				'multiplayer-prompting-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) => Msg.ChangedMultiplayerPromptingEnabled({ enabled })),
				),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((org) => Msg.ChangedOrgMembers({ org }))),
			),
			Subscription.make(
				'task-permissions',
				[permissionTask?.id ?? null, permissionTask?.resource_owner_user_id ?? null, authUserId],
				([id, ownerId, userId]) =>
					taskPermissionsStream(
						id === null || ownerId === null ? undefined : { id, resource_owner_user_id: ownerId },
						userId ?? undefined,
					).pipe(Stream.map((permissions) => Msg.ChangedTaskPermissions({ permissions }))),
			),
			Subscription.make(
				'prompting-now',
				[expiresAt === null || expiresAt === undefined ? null : String(expiresAt)],
				([key]) =>
					multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(
						Stream.map((now) => Msg.Ticked({ now })),
					),
			),
			Subscription.make(
				'session-host',
				[hostId, sessionOrganizationId, createdBy],
				([host, organization, creator]) =>
					sessionHostSnapshotStream({
						host_id: host,
						organization_id: organization ?? undefined,
						created_by: creator ?? undefined,
					}).pipe(Stream.map((snapshot) => Msg.ChangedHostSnapshot({ snapshot }))),
			),
			Subscription.make(
				'session-host-usage-limits',
				[hostId, sessionOrganizationId, createdBy, session?.coding_agent ?? null],
				() =>
					sessionHostUsageLimitsStream(session).pipe(
						Stream.map((usageLimits) => Msg.ChangedHostUsageLimits({ usageLimits })),
					),
			),
			Subscription.make(
				'session-host-auth',
				sessionHostAuthStream().pipe(Stream.map((auth) => Msg.ChangedHostAuth({ auth }))),
			),
			Subscription.make(
				'local-daemon-enabled',
				localDaemonEnabledStream().pipe(Stream.map((enabled) => Msg.ChangedLocalDaemonEnabled({ enabled }))),
			),
			Subscription.make(
				'verified-claude-path',
				verifiedClaudePathStream().pipe(Stream.map((path) => Msg.ChangedVerifiedClaudePath({ path }))),
			),
			Subscription.make(
				'target-host-online',
				[model.launchDaemon.targetHostId, model.userInfo.dbOrganizationId ?? null, model.hostAuth.userId],
				([targetHostId, dbOrganizationId, userId]) =>
					isHostOnlineStream(
						hostOnlineIdentity({ targetHostId, dbOrganizationId: dbOrganizationId ?? undefined, userId }),
					).pipe(Stream.map((online) => Msg.ChangedTargetHostOnline({ isOnline: online.isOnline }))),
			),
			model.launchDaemon.status === 'waiting-for-host' &&
				Subscription.make('host-wait', [model.launchDaemon.targetHostId], () =>
					hostWaitExpiryStream().pipe(Stream.map(() => Msg.ExpiredHostWait())),
				),
			Subscription.make('auto-advance-task', [taskId], ([id]) =>
				autoAdvanceTaskStream(id ?? undefined).pipe(Stream.map((read) => Msg.ChangedAutoAdvanceTask({ read }))),
			),
			Subscription.make('user-settings', [taskId, authUserId], ([id, userId]) =>
				taskUserSettingsStream(id ?? undefined, userId ?? undefined).pipe(
					Stream.map((read) => Msg.ChangedUserSettings({ read })),
				),
			),
			Subscription.make(
				'iterate-dialog-silenced',
				iterateDialogSilencedStream().pipe(
					Stream.map((silenced) => Msg.ChangedIterateDialogSilenced({ silenced })),
				),
			),
			Subscription.make(
				'bypass-nudge-silenced',
				bypassNudgeSilencedStream().pipe(
					Stream.map((silenced) => Msg.ChangedBypassNudgeSilenced({ silenced })),
				),
			),
			Subscription.make('nudge-dismissed', [sessionId], ([id]) =>
				nudgeDismissedStream(id).pipe(Stream.map((dismissed) => Msg.ChangedNudgeDismissed({ dismissed }))),
			),
			Subscription.make(
				'artifact-viewer',
				artifactViewerFieldsStream().pipe(Stream.map((viewer) => Msg.ChangedViewer({ viewer }))),
			),
			Subscription.make(
				'right-sidebar-size',
				rightSidebarSizeStream().pipe(Stream.map((size) => Msg.ChangedRightSidebarSize({ size }))),
			),
			Subscription.make('stored-sidebar', [sessionId], ([id]) =>
				sessionSidebarStoredStateStream(id).pipe(Stream.map((stored) => Msg.ChangedStoredSidebar({ stored }))),
			),
			Subscription.make('selected-artifact', [selectedArtifactId], ([id]) =>
				artifactContentStream(id).pipe(Stream.map((content) => Msg.ChangedSelectedArtifact({ content }))),
			),
			Subscription.make('selected-artifact-image-url', [selectedArtifactId], ([id]) =>
				selectedArtifactImageUrlStream(id).pipe(
					Stream.map((url) => Msg.ChangedSelectedArtifactImageUrl({ url })),
				),
			),
			Subscription.make('db-artifacts', [taskId], ([id]) =>
				sessionDbArtifactsStream(id).pipe(Stream.map((artifacts) => Msg.ChangedDbArtifacts({ artifacts }))),
			),
			Subscription.make('task-artifacts-prefetch', [taskId], ([id]) => taskArtifactsPrefetchStream(id)),
			Subscription.make('artifact-download-urls', [taskId], ([id]) => artifactDownloadUrlsStream(id)),
			Subscription.make('force-legacy-viewer', [selectedArtifactId], ([id]) =>
				zustandStream(useArtifactViewerStore, (state) =>
					id ? !!state.forceLegacyViewerByArtifactId[id] : false,
				).pipe(Stream.map((force) => Msg.ChangedForceLegacyViewer({ force }))),
			),
			Subscription.make(
				'confirm-before-interrupting',
				confirmBeforeInterruptingSubAgentsStream().pipe(
					Stream.map((confirm) => Msg.ChangedConfirmBeforeInterrupting({ confirm })),
				),
			),
			Subscription.make('dismissed-next-step', [lastNextStepEventId], ([id]) =>
				dismissedNextStepEventIdStream(id).pipe(
					Stream.map((eventId) => Msg.ChangedDismissedNextStep({ eventId })),
				),
			),
			Subscription.make('last-next-step-in-viewport', [lastNextStepEventId], ([id]) =>
				eventInViewportStream(refs.virtualizer, refs.scrollContainer, id).pipe(
					Stream.map((inViewport) => Msg.ChangedLastNextStepInViewport({ inViewport })),
				),
			),
			Subscription.make('oldest-approval-in-viewport', [oldestPendingApprovalEventId], ([id]) =>
				eventInViewportStream(refs.virtualizer, refs.scrollContainer, id).pipe(
					Stream.map((inViewport) => Msg.ChangedOldestApprovalInViewport({ inViewport })),
				),
			),
			Subscription.make(
				'sibling-sessions',
				[
					taskId,
					d.autoAdvanceConfig.targetLabel,
					bigintToNumber(session?.created_at) ?? null,
					session?.id ?? null,
				],
				([id, targetLabel, cutoffMs, excludeSessionId]) =>
					existingSessionForNextStepStream({ taskId: id, targetLabel, cutoffMs, excludeSessionId }).pipe(
						Stream.map((read) => Msg.ChangedSiblings({ read })),
					),
			),
			// The one-shot entry scroll: pending approval first, bottom otherwise.
			smartEntryWaiting &&
				Subscription.make('smart-entry', [sessionId, oldestPendingApprovalEventId, d.events.length], () => {
					const { state, navigation } = stateOf(model, props, d)
					return smartEntryFrameStream.pipe(
						Stream.map(() =>
							Msg.ReachedSmartEntryFrame({
								effect: runSmartEntryTarget(
									selectSmartEntryTarget(oldestPendingApprovalEventId, d.events),
									{
										scrollToPendingApprovalEvent: state.nextStep.scrollToPendingApprovalEvent,
										jumpToBottom: navigation.jumpToBottom,
									},
								),
							}),
						),
					)
				}),
			Subscription.make('workspace-base-directory', [taskId, authUserId], ([id, userId]) =>
				workspaceBaseDirectoryStream(id, userId).pipe(
					Stream.map((baseDirectory) => Msg.ChangedWorkspaceBaseDirectory({ baseDirectory })),
				),
			),
			Subscription.make(
				'conversation-scroll',
				conversationNavigationScrollStream({
					state: refs.navigationState,
					virtualizerRef: refs.virtualizer,
					visibleEventIndexRef: refs.visibleEventIndex,
				}),
			),
			// The composer may unmount without a blur callback, so reset on page teardown.
			Subscription.make(
				'editor-focus-reset',
				heldStream({
					hold: () => () => {
						useFocusStore.getState().setIsEditorFocused(false)
					},
				}),
			),
		]
	},
	// Headless: the caller's closure draws the page under the contexts this provider shares (`SessionDetailProvider` below).
	parts: (p, model) => {
		const d = deriveOf(model, p.props)
		const { state, navigation } = stateOf(model, p.props, d)
		return { state, navigation, sessionUiStore: model.sessionUiStore }
	},
})

/**
 * The port of `SessionDetailProvider`: owns the session detail page's data and feature state, and shares it with what is
 * drawn under a session that exists (`SessionDetailContextProvider`, and `SessionDiffContextProvider` under a session with a
 * task). Draw it as `SessionDetailProvider(h, { props: { sessionId, searchDiff, paletteIcon? }, slots: { children } })`.
 *
 * Loading and not-found states draw in place of `children`. A new `sessionId` starts the whole provider over, as the React
 * provider's `key` did. `paletteIcon` turns the palette entries' icon data into the React components the command palette
 * registry still takes.
 */
const TaskAssignmentMessage = UiSchema.TaggedEnum({ RequestedClose: {} })

const CloseTaskAssignment = Command.make(
	'app/sessionDetail/CloseTaskAssignment',
	{ args: { close: opaque<() => void>() } },
	({ close }) =>
		Effect.sync(() => {
			close()
			return Component.noop
		}),
)

// The dialog's close event reaches the provider's state through the callback `state` carries, so the dialog can stand in the
// caller's closure and not in a component of the provider's own.
const TaskAssignmentHost = Html.component({
	name: 'SessionTaskAssignmentHost',
	props: Schema.Struct({
		session: Schema.Struct({ id: Schema.String, task_id: Schema.NullOr(Schema.String) }),
		open: Schema.Boolean,
		close: opaque<() => void>(),
	}),
	model: Schema.Null,
	message: TaskAssignmentMessage,
	restore: false,
}).make({
	init: () => null,
	update: {
		RequestedClose: ($) => $.set(null).run(CloseTaskAssignment.make({ close: $.props.close })),
	},
	view: (h) =>
		SessionTaskAssignmentDialog(h, {
			props: { session: h.props.session, open: h.props.open },
			onEmit: { RequestedClose: () => TaskAssignmentMessage.RequestedClose() },
		}),
})

export const SessionDetailProvider = <Msg, R = never>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: typeof SessionDetailProviderProps.Type
		readonly slots: { readonly children?: View.Input<Msg, R> }
	},
) =>
	SessionDetailProviderForSession(h, {
		key: input.props.sessionId,
		props: input.props,
		view: (owner) => {
			const { state, sessionUiStore } = owner
			const { session } = state
			const sessionContent = () => {
				if (!session) {
					return state.isSessionLoading || !state.isSessionReady
						? DetailPageLoading(h, { label: LOADING_LABEL })
						: DetailPageNotFound(h, {
								title: 'Session not found',
								description: 'It may have been deleted, or it may belong to a different organization.',
								backTo: { label: 'Back to sessions', path: '/sessions' },
							})
				}
				const detail: SessionDetailContextValue = { ...state, session }
				const { task_id: sessionTaskId } = session
				return SessionDetailContextProvider(h, {
					props: { detail, sessionUiStore },
					view: () =>
						Fragment(h, {
							key: 'session',
							props: {},
							slots: {
								children: [
									sessionTaskId
										? TaskDiffScope(h, {
												key: sessionTaskId,
												props: { taskId: sessionTaskId },
												slots: {
													children: SessionDetailWithDiff(h, {
														key: sessionTaskId,
														props: {
															taskId: sessionTaskId,
															detail,
															searchDiff: input.props.searchDiff,
														},
														slots: { children: input.slots.children },
													}),
													loading: DetailPageLoading(h, { label: LOADING_LABEL }),
													missing: input.slots.children,
												},
											})
										: Fragment(h, {
												key: 'content',
												props: {},
												slots: { children: input.slots.children },
											}),
									TaskAssignmentHost(h, {
										props: {
											session,
											open: state.archiveTask.isTaskAssignmentOpen,
											close: () => state.archiveTask.setIsTaskAssignmentOpen(false),
										},
									}),
								],
							},
						}),
				})
			}
			// Preserve pre-readiness registration lifetime. These are siblings of the content, never wrappers around it. Keep
			// them after the content: descendant Escape handlers must register first.
			return Fragment(h, {
				key: 'root',
				props: {},
				slots: {
					children: [
						sessionContent(),
						SessionKeyboardBindings(h, { props: { state, navigation: owner.navigation, sessionUiStore } }),
						SessionPaletteBindings(h, {
							props: { state, sessionUiStore, paletteIcon: input.props.paletteIcon },
						}),
					],
				},
			})
		},
	})
