import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { ArtifactPresentationHandle } from '@humanlayer/ui/artifact-viewer-v2'
import { ArtifactSearchBar } from '@humanlayer/ui/components/artifact-search-bar.ui'
import {
	getArtifactViewerViewOptions,
	getDisplayedArtifactViewMode,
	type ArtifactViewMode,
} from '@humanlayer/ui/components/artifact-viewer.ui'
import {
	ArtifactViewerTabs,
	CONTENT_COPY_MENU_VALUE,
	ContentCopyButton,
	CopyArtifactContents,
} from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { CopyCommentText } from '@humanlayer/ui/components/comment-card.ui'
import type { CommentsBulkActionsDropdownProps as BulkActionsProps } from '@humanlayer/ui/components/comments-bulk-actions-dropdown.ui'
import {
	CommentsBulkActionsDropdownView,
	CommentsBulkActionsOverflowItem,
	commentsBulkActionOutcome,
	commentsBulkActionsOverflowEntry,
} from '@humanlayer/ui/components/comments-bulk-actions-dropdown.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import type { JsonArtifactSearchHandle } from '@humanlayer/ui/components/json-artifact/json-artifact-search'
import { createJsonArtifactSearchHandle } from '@humanlayer/ui/components/json-artifact/json-artifact-view.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import {
	getArtifactRendererKind,
	isJsonlFile,
	isPreviewableFile,
	isRenderedArtifactFile,
	isStructuredArtifactFile,
} from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { ArtifactSearch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import type { Editor } from '@tiptap/react'
import { Effect, Predicate, Queue, Schema, Stream } from 'effect'
import { ChevronLeft, Expand, RotateCcw, Search, Share, Shrink } from 'lucide'
import { toast } from 'sonner'

import { createArtifactActions } from '@/actions/artifacts'
import { ArtifactVersionSelectors } from '@/components/artifact-viewer-v2/ArtifactVersionSelectors.ui'
import {
	type ArtifactVersionsState,
	artifactVersionsStream,
	retryArtifactVersions,
	selectVersionDestination,
	selectVersionSource,
} from '@/components/artifact-viewer-v2/useArtifactVersions.ui'
import {
	ArtifactActionsMenuItems,
	artifactActionsMenuEntries,
	runArtifactAction,
	type ArtifactActionValue,
} from '@/components/ArtifactActionsMenuItems.ui'
import { ARTIFACT_ACTION_OVERFLOW_ORDER } from '@/components/ArtifactActionTray.types'
import { ArtifactActionTray, type ArtifactActionTrayAction } from '@/components/ArtifactActionTray.ui'
import { ArtifactSwitcherPopover } from '@/components/ArtifactSwitcherPopover.ui'
import { ArtifactViewerSurface } from '@/components/ArtifactViewerSurface.ui'
import {
	ArtifactViewerVersionButton,
	ArtifactViewerVersionMenuItem,
	artifactViewerVersionActionOf,
	toggleArtifactViewerVersion,
} from '@/components/ArtifactViewerVersionToggle.ui'
import {
	AppendToAgentInput,
	ResolveAllComments,
	artifactCommentsStream,
	bulkActionsUserLookupOf,
	commentsBulkActionsStateOf,
	unresolvedThreadsOf,
} from '@/components/CommentsBulkActionsDropdown.ui'
import { WiredArtifactViewerEvents } from '@/components/WiredArtifactViewer.ui'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { listenForArtifactFullscreenExit } from '@/hooks/hotkeys/artifact-fullscreen-hotkeys'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { artifactCommentCounts, openCommentRowsStream } from '@/hooks/live-queries/useArtifactCommentCounts.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useSessionInputStore } from '@/hooks/stores/sessionInputStore'
import {
	endKeyboardNavigation,
	initKeyboardNavigationProtection,
	keyboardNavigationEndStream,
	shouldIgnoreMouseEvent,
	startKeyboardNavigation,
} from '@/hooks/useKeyboardNavigationProtection.ui'
import { localTaskArtifactDirectoryStream } from '@/hooks/useLocalTaskArtifactDirectory.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { type ArtifactViewerMode, resolveArtifactViewerMode } from '@/lib/artifact-viewer-mode'
import { hasMacWindowControls, MAC_WINDOW_CONTROLS_INSET_WIDE_CLASS } from '@/lib/tauri-chrome'
import { isTauri } from '@/lib/utils'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { SidebarArtifactFocusSurface } from './SidebarArtifactFocusSurface.ui'

// react-hotkeys-hook's `mod` token matches either Meta or Ctrl, so we pick the
// platform key explicitly to avoid Ctrl+F/Ctrl+G firing on macOS.
export const IS_MAC = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
export const FIND_HOTKEY = IS_MAC ? 'meta+f' : 'ctrl+f'
export const FIND_NEXT_HOTKEY = IS_MAC ? 'meta+g' : 'ctrl+g'
export const FIND_PREV_HOTKEY = IS_MAC ? 'shift+meta+g' : 'shift+ctrl+g'

// The session/task detail pages activate an ARTIFACT_PANEL scope boundary as
// soon as an artifact is selected (sessions/$sessionId.tsx HotkeyScopeBoundary),
// which disables the parent SESSION_DETAIL/TASK_DETAIL scopes. Include the
// artifact-panel scope so search hotkeys still fire while previewing.
export const SEARCH_HOTKEY_SCOPES = [
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.TASK_DETAIL,
	HOTKEY_SCOPES.ARTIFACT_PANEL,
]

// ⇧A opens the artifact switcher from the same surfaces as search: the host
// page scopes plus the artifact-panel scope this viewer activates.
export const SWITCHER_TOGGLE_SCOPES = SEARCH_HOTKEY_SCOPES
export const REVIEW_VIEW_MODES: readonly ArtifactViewMode[] = ['rendered', 'raw', 'diff']

export interface SidebarArtifactRecord {
	is_deleted?: boolean | null
	content?: string | null
	file_name?: string | null
	task_slug?: string | null
	storage_type?: string | null
	resource_owner_user_id?: string | null
	last_updated_at?: { toString(): string } | null
	share_key?: string | null
	share_enabled?: boolean | null
}

export function getSidebarArtifactFields(
	artifact: SidebarArtifactRecord | null | undefined,
	metadata?: SessionArtifact,
) {
	const fileName = artifact?.file_name ?? metadata?.path.split('/').pop() ?? ''
	const taskSlug = artifact?.task_slug ?? ''
	return {
		content: artifact?.content ?? '',
		fileName,
		filePath: taskSlug && fileName ? `.humanlayer/tasks/${taskSlug}/${fileName}` : fileName,
		isDeleted: Boolean(artifact?.is_deleted),
		isS3Artifact: artifact?.storage_type === 's3',
		lastUpdatedAt: artifact?.last_updated_at?.toString(),
		resourceOwnerUserId: artifact?.resource_owner_user_id ?? metadata?.resourceOwnerUserId ?? '',
		shareEnabled: artifact?.share_enabled ?? false,
		shareKey: artifact?.share_key ?? undefined,
		storageType: artifact?.storage_type ?? undefined,
	}
}

export function getSidebarViewMode(
	fileName: string,
	artifactViewMode: ArtifactViewMode,
	isReviewMode: boolean,
): ArtifactViewMode {
	if (!isRenderedArtifactFile(fileName)) return 'raw'
	return artifactViewMode === 'diff' && !isReviewMode ? 'rendered' : artifactViewMode
}

/** Supplied only by the desktop session host; task/mobile callers keep their old topology. */
export interface SessionArtifactPresentation {
	onEnter: () => void
	handleRef: { current: ArtifactPresentationHandle | null }
	mode: Extract<ArtifactViewerMode, { kind: 'review' }>
	isFullscreen: boolean
	onExit: () => void
}

// The port of `SidebarWidgetArtifactViewer`: the artifact viewer of the right pane (header with the switcher and the action tray, the
// search bar, the version selectors of the diff view and the viewer surface), in the sidebar and, for a session host, fullscreen.
//
//   SidebarWidgetArtifactViewer(h, {
//     props: { artifacts, selectedArtifactId, artifactViewMode, taskId, pendingScrollCommentId?,
//              sessionPresentation?: { mode, isFullscreen } },
//     onEmit: { RequestedClose, RequestedSelectArtifact: ({ id }), RequestedViewMode: ({ mode }), RequestedEnterPresentation,
//               RequestedExitPresentation, RegisteredPresentationHandle: ({ handle }), FinishedCommentScroll },
//   })
//
// What React took as callbacks and refs: `onArtifactClose`, `onArtifactSelect` and `onArtifactViewModeChange` are the first three events,
// `sessionPresentation.onEnter` and `.onExit` are the two presentation requests (the host maps each to its callback, or to nothing, as React's
// optional callbacks did), `sessionPresentation.handleRef` is `RegisteredPresentationHandle` (React cleared the ref when the viewer went away,
// which no event can say) and `onScrollComplete` is `FinishedCommentScroll`. `sessionPresentation` is given only by the desktop session host.
// `isOwner` and `hideShareableLinkOption` were never read, so they are not props.
//
// What differs from React:
//   - The refs are Mounts (`CapturedScrollContainer`) and the viewer's `CreatedEditor` event; the focus surface is found from the scroll element.
//   - `structuredSearchRef` is a `createJsonArtifactSearchHandle` created by a Subscription keyed on the content.
//   - Ctrl+G / Shift+Ctrl+G step the search through the owner's `step` prop, so with one match they do nothing, where React re-scrolled to it.
//   - The share menu and the comments menu draw their popups inside one `display: contents` element, as the tray's action wrapper is not theirs.
//   - The diff entry of the view options is never disabled: React's `versionDiff === undefined` was always false.

const SCROLL_CONTAINER_DOCUMENT = '.artifact-viewer-v2-document'
const FOCUS_SURFACE = '[data-right-pane-focus-surface]'
const SIDEBAR_SHARING_SOURCE = 'artifact-sidebar'

type SessionMode = Extract<ArtifactViewerMode, { kind: 'review' }>
type Threads = BulkActionsProps['threads']
type UserLookup = NonNullable<BulkActionsProps['userLookup']>
type CommentRows = ReadonlyArray<{ readonly artifact_id: string }>

export const SidebarWidgetArtifactViewerProps = Schema.Struct({
	/** Supplied only by the desktop session host; task and mobile callers keep their old topology. */
	sessionPresentation: Schema.optional(Schema.Struct({ mode: opaque<SessionMode>(), isFullscreen: Schema.Boolean })),
	artifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	selectedArtifactId: Schema.String,
	artifactViewMode: opaque<ArtifactViewMode>(),
	taskId: Schema.String,
	pendingScrollCommentId: Schema.optional(Schema.NullOr(Schema.String)),
})
type Props = typeof SidebarWidgetArtifactViewerProps.Type

export const SidebarWidgetArtifactViewerEvents = UiSchema.TaggedEnum({
	/** `onArtifactClose`. */
	RequestedClose: {},
	/** `onArtifactSelect`. */
	RequestedSelectArtifact: { id: Schema.String },
	/** `onArtifactViewModeChange`. */
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	/** `sessionPresentation.onEnter`. */
	RequestedEnterPresentation: {},
	/** `sessionPresentation.onExit`. */
	RequestedExitPresentation: {},
	/** `sessionPresentation.handleRef.current = handle`. */
	RegisteredPresentationHandle: { handle: opaque<ArtifactPresentationHandle>() },
	/** `onScrollComplete`. */
	FinishedCommentScroll: {},
})
const Events = SidebarWidgetArtifactViewerEvents

const SidebarWidgetArtifactViewerMessage = UiSchema.TaggedEnum({
	ChangedArtifact: { artifact: opaque<SidebarArtifactRecord | null>() },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ChangedDownloadUrl: { url: Schema.NullOr(Schema.String) },
	ChangedCommentRows: { rows: opaque<CommentRows>() },
	ChangedVersions: { versions: opaque<ArtifactVersionsState>() },
	ChangedWorkingDirectory: { directory: Schema.NullOr(Schema.String) },
	ChangedComments: { comments: opaque<ArtifactComment[]>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedCanAppend: { canAppend: Schema.Boolean },
	CreatedStructuredHandle: { handle: opaque<JsonArtifactSearchHandle>() },
	ChangedStructuredSearch: { query: Schema.String, activeIndex: Schema.Number },
	CapturedScrollContainer: { scrollContainer: opaque<HTMLElement>() },
	CreatedEditor: { editor: opaque<Editor>() },
	EndedKeyboardNavigation: { generation: Schema.Number },
	NavigatedSearch: {},
	RequestedCloseSearch: {},
	RequestedToggleSearch: {},
	ClickedToggleSearch: {},
	ClickedToggleVersion: {},
	ClickedBack: {},
	ClickedRestore: {},
	ClickedEnterFullscreen: {},
	ClickedExitFullscreen: {},
	PressedExitFullscreen: {},
	PressedScrollDown: {},
	PressedScrollUp: {},
	PressedScrollToBottom: {},
	PressedScrollToTop: {},
	PressedPreviousViewMode: {},
	PressedNextViewMode: {},
	PressedFind: {},
	PressedFindNext: {},
	PressedFindPrevious: {},
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	PickedArtifact: { id: Schema.String },
	PickedOverflowItem: { value: Schema.String },
	PickedArtifactAction: { value: Schema.String },
	PickedCommentsAction: { action: Schema.Literals(['copy', 'send', 'send-and-resolve', 'resolve-all']) },
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	RequestedVersionRetry: {},
	RegisteredViewerPresentationHandle: { handle: opaque<ArtifactPresentationHandle>() },
	FinishedViewerCommentScroll: {},
})
const Msg = SidebarWidgetArtifactViewerMessage
type Message = typeof Msg.Type
type ViewerEvent = typeof WiredArtifactViewerEvents.Type

const Model = Schema.Struct({
	// `useArtifactContent(selectedArtifactId).artifact`.
	artifact: opaque<SidebarArtifactRecord | null>(),
	userInfo: opaque<UserInfoState>(),
	// `useArtifactViewerStore().forceLegacyViewerByArtifactId[selectedArtifactId]`.
	forceLegacyViewer: Schema.Boolean,
	// `downloadData?.downloadUrl ?? null` of the S3 download query.
	downloadUrl: Schema.NullOr(Schema.String),
	// The org's open comment rows: `useArtifactCommentCounts` scopes them to the shown artifacts in the view.
	commentRows: opaque<CommentRows>(),
	versions: opaque<ArtifactVersionsState>(),
	// `useLocalTaskArtifactDirectory(taskId)` of the share menu.
	workingDirectory: Schema.NullOr(Schema.String),
	// `useWiredCommentsBulkActions`: the unresolved threads, the members that name their authors, and whether the input editor can take text.
	threads: opaque<Threads>(),
	userLookup: opaque<UserLookup>(),
	canAppend: Schema.Boolean,
	// `editorRef.current`, `structuredSearchRef.current` and `scrollRef.current`.
	editor: Schema.NullOr(opaque<Editor>()),
	structuredHandle: Schema.NullOr(opaque<JsonArtifactSearchHandle>()),
	structuredSearch: Schema.Struct({ query: Schema.String, activeIndex: Schema.Number }),
	scrollContainer: Schema.NullOr(opaque<HTMLElement>()),
	// `useArtifactSearch`'s `isOpen`, which the search owner takes as a prop, and the next/previous requests of its hotkeys.
	searchOpen: Schema.Boolean,
	searchStep: Schema.Struct({ id: Schema.Number, direction: Schema.Literals(['next', 'previous']) }),
	// `useKeyboardNavigationProtection()`.
	keyboardNavigation: Schema.Struct({ navigating: Schema.Boolean, generation: Schema.Number }),
})
type PanelModel = typeof Model.Type

// What `useArtifactVersions` returned before its list loaded.
const emptyVersions = (content: string): ArtifactVersionsState => ({
	options: [],
	sourceId: null,
	destinationId: 'latest',
	sourceLabel: null,
	destinationLabel: 'Latest',
	sourceText: null,
	destinationText: content,
	isLoading: false,
	error: null,
})

const initialUserInfo: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const searchScopesOf = (fullscreen: boolean): string[] =>
	fullscreen ? [HOTKEY_SCOPES.ARTIFACT_FULLSCREEN, HOTKEY_SCOPES.ARTIFACT_V2_FULLSCREEN_REVIEW] : SEARCH_HOTKEY_SCOPES

// What the render and the hotkeys both need from the props and the Model.
const deriveState = (props: Props, model: PanelModel) => {
	const metadata = props.artifacts.find((artifact) => artifact.id === props.selectedArtifactId)
	const fields = getSidebarArtifactFields(model.artifact, metadata)
	const viewerMode =
		props.sessionPresentation?.mode ??
		resolveArtifactViewerMode({
			artifactId: props.selectedArtifactId,
			fileName: fields.fileName,
			forceLegacyViewer: model.forceLegacyViewer,
			commentContext: {
				taskId: props.taskId,
				resourceOwnerUserId: fields.resourceOwnerUserId,
				organizationId: model.userInfo.dbOrganizationId,
				userId: model.userInfo.userId,
			},
		})
	const isReviewMode = viewerMode.kind === 'review'
	const effectiveViewMode = getSidebarViewMode(fields.fileName, props.artifactViewMode, isReviewMode)
	const searchTab = effectiveViewMode === 'diff' ? 'rendered' : effectiveViewMode
	return {
		fields,
		viewerMode,
		isReviewMode,
		effectiveViewMode,
		viewOptions: getArtifactViewerViewOptions(fields.fileName, isReviewMode),
		searchEnabled: effectiveViewMode !== 'diff',
		searchTab,
		rendererKind: getArtifactRendererKind(fields.fileName, searchTab),
		fullscreen: Boolean(props.sessionPresentation?.isFullscreen),
	}
}

const CaptureScrollContainer = Mount.make(
	'app/sidebar-artifact-viewer/CaptureScrollContainer',
	{},
	(node: HTMLDivElement) => Effect.succeed(node),
)

// `getScrollContainer`: the v2 document inside the scroll node, or the scroll node.
const ScrollArtifact = Command.make(
	'app/sidebar-artifact-viewer/ScrollArtifact',
	{
		args: {
			scrollContainer: opaque<HTMLElement | null>(),
			target: Schema.Literals(['down', 'up', 'bottom', 'top']),
		},
	},
	({ scrollContainer, target }) =>
		Effect.sync(() => {
			const element = scrollContainer?.querySelector<HTMLElement>(SCROLL_CONTAINER_DOCUMENT) ?? scrollContainer
			if (element === null) {
				return
			}
			switch (target) {
				case 'down':
					element.scrollBy({ top: 100 })
					return
				case 'up':
					element.scrollBy({ top: -100 })
					return
				case 'bottom':
					element.scrollTo({ top: element.scrollHeight })
					return
				case 'top':
					element.scrollTo({ top: 0 })
					return
			}
		}).pipe(Effect.as(Component.noop)),
)

// `openFullscreenModal()` for a previewable file, `openFullscreen()` otherwise.
const OpenArtifactFullscreen = Command.make(
	'app/sidebar-artifact-viewer/OpenArtifactFullscreen',
	{ args: { previewable: Schema.Boolean } },
	({ previewable }) =>
		Effect.sync(() => {
			const store = useArtifactViewerStore.getState()
			if (previewable) {
				store.openFullscreenModal()
			} else {
				store.openFullscreen()
			}
		}).pipe(Effect.as(Component.noop)),
)

// `artifactActions.restoreArtifact({ artifactId })` with its toasts.
const RestoreArtifact = Command.make(
	'app/sidebar-artifact-viewer/RestoreArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			const syncInternal = readBridge(SyncInternalBridge)
			if (sync === null || syncInternal === null) {
				return Effect.die(new Error('useSync must be used within a SyncProvider'))
			}
			const actions = createArtifactActions(
				sync.artifactsMetadataCollection,
				{ artifacts: readBridge(ApiBridge).client.artifacts },
				syncInternal.confirmTx.artifactsMetadata,
			)
			return Effect.try(() => {
				actions.restoreArtifact({ artifactId })
			}).pipe(
				Effect.match({
					onSuccess: () => {
						toast.success('Artifact restored', { duration: 3000, closeButton: true })
					},
					onFailure: () => {
						toast.error('Failed to restore artifact')
					},
				}),
			)
		}).pipe(Effect.as(Component.noop)),
)

const RUNNABLE_ACTIONS = ['copy-contents', 'share', 'open-in-editor', 'copy-path', 'copy-relative-path'] as const
const RunnableAction = Schema.Literals(RUNNABLE_ACTIONS)

const runnableActionOf = (value: string): Exclude<ArtifactActionValue, 'delete'> | undefined =>
	RUNNABLE_ACTIONS.find((action) => action === value)

const RunArtifactMenuAction = Command.make(
	'app/sidebar-artifact-viewer/RunArtifactMenuAction',
	{
		args: {
			value: RunnableAction,
			artifactId: Schema.String,
			filePath: Schema.optional(Schema.String),
			workingDirectory: Schema.NullOr(Schema.String),
			content: Schema.String,
		},
	},
	({ value, artifactId, filePath, workingDirectory, content }) =>
		runArtifactAction(value, {
			artifactId,
			filePath,
			workingDirectory,
			content,
			sharingSource: SIDEBAR_SHARING_SOURCE,
		}).pipe(Effect.as(Component.noop)),
)

const ToggleArtifactViewerVersion = Command.make(
	'app/sidebar-artifact-viewer/ToggleArtifactViewerVersion',
	{ args: { artifactId: Schema.String, forceLegacyViewer: Schema.Boolean } },
	({ artifactId, forceLegacyViewer }) =>
		Effect.sync(() => {
			toggleArtifactViewerVersion(artifactId, forceLegacyViewer)
		}).pipe(Effect.as(Component.noop)),
)

const SelectVersionSource = Command.make(
	'app/sidebar-artifact-viewer/SelectVersionSource',
	{ args: { artifactId: Schema.String, destinationId: Schema.String, id: Schema.String } },
	({ artifactId, destinationId, id }) =>
		selectVersionSource(artifactId, destinationId, id).pipe(Effect.as(Component.noop)),
)

const SelectVersionDestination = Command.make(
	'app/sidebar-artifact-viewer/SelectVersionDestination',
	{ args: { artifactId: Schema.String, sourceId: Schema.NullOr(Schema.String), id: Schema.String } },
	({ artifactId, sourceId, id }) =>
		selectVersionDestination(artifactId, sourceId, id).pipe(Effect.as(Component.noop)),
)

const RetryArtifactVersions = Command.make(
	'app/sidebar-artifact-viewer/RetryArtifactVersions',
	{ args: { artifactId: Schema.String, sourceId: Schema.NullOr(Schema.String), destinationId: Schema.String } },
	({ artifactId, sourceId, destinationId }) =>
		retryArtifactVersions(artifactId, sourceId, destinationId).pipe(Effect.as(Component.noop)),
)

// `cycleMode`.
const cycledViewMode = (direction: -1 | 1, viewMode: ArtifactViewMode): ArtifactViewMode | undefined =>
	REVIEW_VIEW_MODES[
		(REVIEW_VIEW_MODES.indexOf(viewMode) + direction + REVIEW_VIEW_MODES.length) % REVIEW_VIEW_MODES.length
	]

const toViewerEvent = (event: ViewerEvent): Message | undefined =>
	WiredArtifactViewerEvents.match(event, {
		RequestedViewMode: ({ mode }): Message | undefined => Msg.PickedViewMode({ mode }),
		RequestedSearchToggle: (): Message | undefined => Msg.RequestedToggleSearch(),
		RequestedExpand: (): Message | undefined => undefined,
		RequestedCollapse: (): Message | undefined => undefined,
		RequestedClose: (): Message | undefined => undefined,
		RequestedFullscreen: (): Message | undefined => undefined,
		CreatedEditor: ({ editor }): Message | undefined => Msg.CreatedEditor({ editor }),
		RegisteredPresentationHandle: ({ handle }): Message | undefined =>
			Msg.RegisteredViewerPresentationHandle({ handle }),
		PickedVersionSource: ({ id }): Message | undefined => Msg.PickedVersionSource({ id }),
		PickedVersionDestination: ({ id }): Message | undefined => Msg.PickedVersionDestination({ id }),
		RequestedVersionRetry: (): Message | undefined => Msg.RequestedVersionRetry(),
		FinishedCommentScroll: (): Message | undefined => Msg.FinishedViewerCommentScroll(),
	})

export const SidebarWidgetArtifactViewer = Html.component({
	name: 'SidebarWidgetArtifactViewer',
	props: SidebarWidgetArtifactViewerProps,
	model: Model,
	message: SidebarWidgetArtifactViewerMessage,
	events: SidebarWidgetArtifactViewerEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		artifact: null,
		userInfo: initialUserInfo,
		forceLegacyViewer: !!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[props.selectedArtifactId],
		downloadUrl: null,
		commentRows: [],
		versions: emptyVersions(''),
		workingDirectory: null,
		threads: [],
		userLookup: new Map<string, { displayName?: string }>(),
		canAppend: useSessionInputStore.getState().appendToEditor !== null,
		editor: null,
		structuredHandle: null,
		structuredSearch: { query: '', activeIndex: 0 },
		scrollContainer: null,
		searchOpen: false,
		searchStep: { id: 0, direction: 'next' },
		keyboardNavigation: initKeyboardNavigationProtection,
	}),
	update: {
		ChangedArtifact: ($, { artifact }) => $.evolve({ artifact }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ChangedDownloadUrl: ($, { url }) => $.evolve({ downloadUrl: url }),
		ChangedCommentRows: ($, { rows }) => $.evolve({ commentRows: rows }),
		ChangedVersions: ($, { versions }) => $.evolve({ versions }),
		ChangedWorkingDirectory: ($, { directory }) => $.evolve({ workingDirectory: directory }),
		ChangedComments: ($, { comments }) => $.evolve({ threads: unresolvedThreadsOf(comments) }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ userLookup: bulkActionsUserLookupOf(members.membersMap) }),
		ChangedCanAppend: ($, { canAppend }) => $.evolve({ canAppend }),
		CreatedStructuredHandle: ($, { handle }) =>
			$.evolve({ structuredHandle: handle, structuredSearch: { query: '', activeIndex: 0 } }),
		ChangedStructuredSearch: ($, { query, activeIndex }) => $.evolve({ structuredSearch: { query, activeIndex } }),
		CapturedScrollContainer: ($, { scrollContainer }) => $.evolve({ scrollContainer }),
		CreatedEditor: ($, { editor }) => $.evolve({ editor }),
		// `onNavigate: startKeyboardNavigation`.
		NavigatedSearch: ($) => $.evolve({ keyboardNavigation: startKeyboardNavigation($.model.keyboardNavigation) }),
		EndedKeyboardNavigation: ($, { generation }) =>
			$.evolve({ keyboardNavigation: endKeyboardNavigation($.model.keyboardNavigation, generation) }),
		// `searchApi.closeSearch`.
		RequestedCloseSearch: ($) => $.evolve({ searchOpen: false }),
		// `searchApi.toggleSearch`, as the viewer's search button and the tray's ask for it.
		RequestedToggleSearch: ($) => $.evolve({ searchOpen: (open) => !open }),
		ClickedToggleSearch: ($) => $.evolve({ searchOpen: (open) => !open }),
		ClickedToggleVersion: ($) =>
			$.run(
				ToggleArtifactViewerVersion.make({
					artifactId: $.props.selectedArtifactId,
					forceLegacyViewer: $.model.forceLegacyViewer,
				}),
			),
		ClickedBack: ($) => $.emit(Events.RequestedClose()),
		ClickedRestore: ($) =>
			$.props.selectedArtifactId === ''
				? $.model
				: $.run(RestoreArtifact.make({ artifactId: $.props.selectedArtifactId })),
		// `useOpenSidebarArtifactFullscreen`.
		ClickedEnterFullscreen: ($) => {
			if ($.props.sessionPresentation !== undefined) {
				return $.emit(Events.RequestedEnterPresentation())
			}
			return $.evolve({ searchOpen: false }).run(
				OpenArtifactFullscreen.make({
					previewable: isPreviewableFile(deriveState($.props, $.model).fields.fileName),
				}),
			)
		},
		ClickedExitFullscreen: ($) => $.emit(Events.RequestedExitPresentation()),
		PressedExitFullscreen: ($) => $.emit(Events.RequestedExitPresentation()),
		PressedScrollDown: ($) =>
			$.run(ScrollArtifact.make({ scrollContainer: $.model.scrollContainer, target: 'down' })),
		PressedScrollUp: ($) => $.run(ScrollArtifact.make({ scrollContainer: $.model.scrollContainer, target: 'up' })),
		PressedScrollToBottom: ($) =>
			$.run(ScrollArtifact.make({ scrollContainer: $.model.scrollContainer, target: 'bottom' })),
		PressedScrollToTop: ($) =>
			$.run(ScrollArtifact.make({ scrollContainer: $.model.scrollContainer, target: 'top' })),
		PressedPreviousViewMode: ($) => {
			const mode = cycledViewMode(-1, deriveState($.props, $.model).effectiveViewMode)
			return mode === undefined ? $.model : $.emit(Events.RequestedViewMode({ mode }))
		},
		PressedNextViewMode: ($) => {
			const mode = cycledViewMode(1, deriveState($.props, $.model).effectiveViewMode)
			return mode === undefined ? $.model : $.emit(Events.RequestedViewMode({ mode }))
		},
		PressedFind: ($) =>
			deriveState($.props, $.model).searchEnabled ? $.evolve({ searchOpen: (open) => !open }) : $.model,
		PressedFindNext: ($) => $.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'next' as const }) }),
		PressedFindPrevious: ($) =>
			$.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'previous' as const }) }),
		PickedViewMode: ($, { mode }) => $.emit(Events.RequestedViewMode({ mode })),
		PickedArtifact: ($, { id }) => $.emit(Events.RequestedSelectArtifact({ id })),
		// The tray's overflow entries that are plain items: the sub-menus report their own picks.
		PickedOverflowItem: ($, { value }) => {
			if (value === 'search') {
				return $.evolve({ searchOpen: (open) => !open })
			}
			if (value === CONTENT_COPY_MENU_VALUE) {
				return $.run(CopyArtifactContents.make({ content: deriveState($.props, $.model).fields.content }))
			}
			if (value === 'viewer-version') {
				return $.run(
					ToggleArtifactViewerVersion.make({
						artifactId: $.props.selectedArtifactId,
						forceLegacyViewer: $.model.forceLegacyViewer,
					}),
				)
			}
			return $.model
		},
		PickedArtifactAction: ($, { value }) => {
			const action = runnableActionOf(value)
			if (action === undefined) {
				return $.model
			}
			const { fields } = deriveState($.props, $.model)
			return $.run(
				RunArtifactMenuAction.make({
					value: action,
					artifactId: $.props.selectedArtifactId,
					filePath: fields.filePath,
					workingDirectory: $.model.workingDirectory,
					content: fields.content,
				}),
			)
		},
		PickedCommentsAction: ($, { action }) => {
			const outcome = commentsBulkActionOutcome(action, {
				artifactFilename: deriveState($.props, $.model).fields.fileName,
				threads: $.model.threads,
				userLookup: $.model.userLookup,
			})
			const commands: Command.Command<Component.Noop, never>[] = []
			if (outcome.copy !== undefined) {
				commands.push(CopyCommentText.make({ text: outcome.copy }))
			}
			if (outcome.append !== undefined) {
				commands.push(AppendToAgentInput.make({ text: outcome.append }))
			}
			if (outcome.resolve) {
				commands.push(ResolveAllComments.make({ artifactId: $.props.selectedArtifactId }))
			}
			return commands.length === 0 ? $.model : $.run(...commands)
		},
		PickedVersionSource: ($, { id }) =>
			$.run(
				SelectVersionSource.make({
					artifactId: $.props.selectedArtifactId,
					destinationId: $.model.versions.destinationId,
					id,
				}),
			),
		PickedVersionDestination: ($, { id }) =>
			$.run(
				SelectVersionDestination.make({
					artifactId: $.props.selectedArtifactId,
					sourceId: $.model.versions.sourceId,
					id,
				}),
			),
		RequestedVersionRetry: ($) =>
			$.run(
				RetryArtifactVersions.make({
					artifactId: $.props.selectedArtifactId,
					sourceId: $.model.versions.sourceId,
					destinationId: $.model.versions.destinationId,
				}),
			),
		RegisteredViewerPresentationHandle: ($, { handle }) => $.emit(Events.RegisteredPresentationHandle({ handle })),
		FinishedViewerCommentScroll: ($) => $.emit(Events.FinishedCommentScroll()),
	},
	subscriptions: ({ props, model }) => {
		const state = deriveState(props, model)
		const { fullscreen } = state
		const artifactId = props.selectedArtifactId
		const fullscreenOptions = { scopes: [HOTKEY_SCOPES.ARTIFACT_FULLSCREEN], area: 'RIGHT_PANE' } as const
		const findOptions = (isFullscreen: boolean) =>
			({
				scopes: searchScopesOf(isFullscreen),
				enableOnFormTags: true,
				enableOnContentEditable: true,
				preventDefault: true,
				stopPropagation: true,
			}) as const
		const structuredKind = isStructuredArtifactFile(state.fields.fileName)
			? isJsonlFile(state.fields.fileName)
				? 'jsonl'
				: 'json'
			: null
		const hostFullscreenHotkeys = fullscreen && state.effectiveViewMode !== 'rendered'
		return [
			Subscription.make('artifact', [artifactId], ([id]) =>
				artifactContentStream(id === '' ? null : id).pipe(
					Stream.map(({ artifact }) => Msg.ChangedArtifact({ artifact })),
				),
			),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => Msg.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make('force-legacy-viewer', [artifactId], ([id]) =>
				zustandStream(useArtifactViewerStore, (store) => !!store.forceLegacyViewerByArtifactId[id]).pipe(
					Stream.map((forceLegacyViewer) => Msg.ChangedForceLegacyViewer({ forceLegacyViewer })),
				),
			),
			// `useQuery(queryClient.uploads.downloadUrl.queryOptions(...))`.
			Subscription.make('download-url', [artifactId, state.fields.isS3Artifact], ([id, isS3Artifact]) =>
				apiQueryStream(({ queryClient }) => ({
					...queryClient.uploads.downloadUrl.queryOptions({ input: { artifactId: id } }),
					enabled: Boolean(id) && isS3Artifact,
					staleTime: 45 * 60 * 1000,
					retry: false,
				})).pipe(Stream.map((query) => Msg.ChangedDownloadUrl({ url: query.data?.downloadUrl ?? null }))),
			),
			Subscription.make(
				'comment-rows',
				openCommentRowsStream().pipe(Stream.map((rows) => Msg.ChangedCommentRows({ rows }))),
			),
			Subscription.make(
				'versions',
				[artifactId, state.fields.content, state.isReviewMode && state.effectiveViewMode === 'diff'],
				([id, currentContent, enabled]) =>
					artifactVersionsStream({ artifactId: id, currentContent, enabled }).pipe(
						Stream.map((versions) => Msg.ChangedVersions({ versions })),
					),
			),
			Subscription.make('working-directory', [props.taskId], ([taskId]) =>
				localTaskArtifactDirectoryStream(taskId).pipe(
					Stream.map((directory) => Msg.ChangedWorkingDirectory({ directory })),
				),
			),
			Subscription.make('comments', [artifactId], ([id]) =>
				artifactCommentsStream(id).pipe(Stream.map((comments) => Msg.ChangedComments({ comments }))),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => Msg.ChangedOrgMembers({ members }))),
			),
			Subscription.make(
				'can-append',
				zustandStream(useSessionInputStore, (store) => store.appendToEditor !== null).pipe(
					Stream.map((canAppend) => Msg.ChangedCanAppend({ canAppend })),
				),
			),
			// `structuredSearchRef`: the handle the search owner drives, and the state it reports for the JSON tree.
			structuredKind !== null &&
				Subscription.make('structured-search', [state.fields.content, structuredKind], ([content, kind]) =>
					Stream.callback<Message>((queue) =>
						Effect.sync(() => {
							const handle = createJsonArtifactSearchHandle({
								content,
								kind: kind === 'jsonl' ? 'jsonl' : 'json',
								onChange: ({ query, activeIndex }) => {
									Queue.offerUnsafe(queue, Msg.ChangedStructuredSearch({ query, activeIndex }))
								},
							})
							Queue.offerUnsafe(queue, Msg.CreatedStructuredHandle({ handle }))
						}),
					),
				),
			model.keyboardNavigation.navigating &&
				Subscription.make('keyboard-navigation', [model.keyboardNavigation.generation], ([generation]) =>
					keyboardNavigationEndStream().pipe(Stream.map(() => Msg.EndedKeyboardNavigation({ generation }))),
				),
			// `SessionReviewFullscreenBindings`: only while this host owns fullscreen.
			fullscreen &&
				Subscription.make(
					'exit-fullscreen',
					Stream.callback<Message>((queue) =>
						Effect.acquireRelease(
							Effect.sync(() =>
								listenForArtifactFullscreenExit(() => {
									Queue.offerUnsafe(queue, Msg.PressedExitFullscreen())
								}),
							),
							(stop) => Effect.sync(stop),
						),
					),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:j',
					appHotkeyStream('j', fullscreenOptions).pipe(Stream.map(() => Msg.PressedScrollDown())),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:k',
					appHotkeyStream('k', fullscreenOptions).pipe(Stream.map(() => Msg.PressedScrollUp())),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:shift+g',
					appHotkeyStream('shift+g', fullscreenOptions).pipe(Stream.map(() => Msg.PressedScrollToBottom())),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:g>g',
					appHotkeyStream('g>g', { ...fullscreenOptions, preventDefault: true }).pipe(
						Stream.map(() => Msg.PressedScrollToTop()),
					),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:h',
					appHotkeyStream('h', fullscreenOptions).pipe(Stream.map(() => Msg.PressedPreviousViewMode())),
				),
			hostFullscreenHotkeys &&
				Subscription.make(
					'hotkey:l',
					appHotkeyStream('l', fullscreenOptions).pipe(Stream.map(() => Msg.PressedNextViewMode())),
				),
			isTauri() &&
				state.searchEnabled &&
				Subscription.make('hotkey:find', [fullscreen], ([isFullscreen]) =>
					appHotkeyStream(FIND_HOTKEY, findOptions(isFullscreen)).pipe(Stream.map(() => Msg.PressedFind())),
				),
			isTauri() &&
				model.searchOpen &&
				Subscription.make('hotkey:find-next', [fullscreen], ([isFullscreen]) =>
					appHotkeyStream(FIND_NEXT_HOTKEY, findOptions(isFullscreen)).pipe(
						Stream.map(() => Msg.PressedFindNext()),
					),
				),
			isTauri() &&
				model.searchOpen &&
				Subscription.make('hotkey:find-previous', [fullscreen], ([isFullscreen]) =>
					appHotkeyStream(FIND_PREV_HOTKEY, findOptions(isFullscreen)).pipe(
						Stream.map(() => Msg.PressedFindPrevious()),
					),
				),
		]
	},
	view: (h, model) => {
		const props = h.props
		const state = deriveState(props, model)
		const { fields, viewerMode, effectiveViewMode, viewOptions, fullscreen } = state
		const artifactId = props.selectedArtifactId
		const searchScopes = searchScopesOf(fullscreen)
		const commentCounts = artifactCommentCounts(model.commentRows, props.artifacts)
		const versionAction = artifactViewerVersionActionOf(model.forceLegacyViewer, viewerMode.canSwitchVersion)
		const commentsState = commentsBulkActionsStateOf(model.threads, model.canAppend)
		const entries = artifactActionsMenuEntries({
			artifactId,
			filePath: fields.filePath,
			workingDirectory: model.workingDirectory,
			content: fields.content,
		})
		const entryItems = entries.flatMap((entry) =>
			Predicate.isTagged(entry, 'Item') ? [{ value: entry.value, label: entry.label }] : [],
		)
		const pickedArtifactAction = ({ value }: { readonly value: string }) => Msg.PickedArtifactAction({ value })
		const displayedViewMode = getDisplayedArtifactViewMode(fields.fileName, effectiveViewMode)
		const viewModeItems = viewOptions.map((option) => ({
			value: option.value,
			label: option.label.charAt(0) + option.label.slice(1).toLowerCase(),
			disabled: option.disabled,
			checked: option.value === displayedViewMode,
		}))

		const artifactActionItems = (menu: Parameters<typeof DropdownMenuItem>[1]) =>
			ArtifactActionsMenuItems(entries, {
				item: (entry, key) =>
					DropdownMenuItem(h, menu, { value: entry.value, children: [entry.label] }).key(key),
				separator: (key) => DropdownMenuSeparator(h, menu).key(key),
			})

		const actions: ArtifactActionTrayAction<Message>[] = []
		if (!fields.isDeleted) {
			actions.push({
				key: 'view-mode',
				placement: 'leading',
				items: [{ value: 'view-mode', label: 'View mode' }],
				inline: ArtifactViewerTabs(h, {
					value: effectiveViewMode,
					onValueChange: (mode) => Msg.PickedViewMode({ mode }),
					fileName: fields.fileName,
					size: 'sm',
					variant: 'underline',
					views: viewOptions,
				}),
				overflow: (menu) => [
					DropdownMenuSub(h, {
						key: 'view-mode',
						props: { items: viewModeItems, parentItem: 'view-mode' },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => {
								const option = viewOptions.find((candidate) => candidate.value === value)
								return option === undefined ? undefined : Msg.PickedViewMode({ mode: option.value })
							},
						},
						view: (sub) =>
							h.div.children(
								DropdownMenuSubTrigger(h, menu, sub, { value: 'view-mode', children: ['View mode'] }),
								DropdownMenuSubContent(h, sub, {
									children: [
										DropdownMenuRadioGroup(h, sub).children(
											viewModeItems.map((item) =>
												DropdownMenuRadioItem(h, sub, {
													value: item.value,
													checked: item.checked,
													children: [item.label],
												}).key(item.value),
											),
										),
									],
								}),
							),
					}),
				],
			})
		}
		if (state.searchEnabled) {
			actions.push({
				key: 'search',
				placement: 'trailing',
				items: [{ value: 'search', label: 'Search in artifact' }],
				inline: Tooltip(h, {
					key: 'search',
					props: {},
					view: (tooltip) =>
						TooltipTrigger(
							tooltip,
							Button(h, {
								variant: 'ghost',
								size: 'icon',
								class: cn('h-6 w-6', model.searchOpen && 'bg-accent text-accent-foreground'),
							})
								.on('click', () => Msg.ClickedToggleSearch())
								.attr('aria-label', 'Search in artifact')
								.attr('aria-pressed', String(model.searchOpen)),
						).children(
							Icon(h, 'Search', Search, { class: 'h-3.5 w-3.5' }),
							TooltipContent(h, tooltip, {
								children: [
									h.p
										.class('flex items-center gap-1')
										.children('Search ', KeyboardShortcut(h).children(IS_MAC ? '⌘+f' : 'Ctrl+f')),
								],
							}),
						),
				}),
				overflow: (menu) => [DropdownMenuItem(h, menu, { value: 'search', children: ['Search in artifact'] })],
			})
		}
		if (!fields.isS3Artifact) {
			actions.push({
				key: 'copy',
				placement: 'trailing',
				items: [{ value: CONTENT_COPY_MENU_VALUE, label: 'Copy artifact contents' }],
				inline: ContentCopyButton(h, { key: 'copy', content: fields.content }),
				overflow: (menu) => [
					DropdownMenuItem(h, menu, { value: CONTENT_COPY_MENU_VALUE, children: ['Copy artifact contents'] }),
				],
			})
		}
		if (versionAction !== null) {
			actions.push({
				key: 'viewer-version',
				placement: 'trailing',
				items: [{ value: 'viewer-version', label: versionAction.label }],
				inline: ArtifactViewerVersionButton(h, {
					key: 'viewer-version',
					action: versionAction,
					onToggle: () => Msg.ClickedToggleVersion(),
				}),
				overflow: (menu) => [
					ArtifactViewerVersionMenuItem(h, menu, { value: 'viewer-version', action: versionAction }),
				],
			})
		}
		actions.push(
			{
				key: 'comments',
				placement: 'trailing',
				items: [commentsBulkActionsOverflowEntry(commentsState)],
				inline: CommentsBulkActionsDropdownView(h, {
					key: 'comments',
					parent: h.div.class('contents'),
					state: commentsState,
					onPicked: (action) => Msg.PickedCommentsAction({ action }),
				}),
				overflow: (menu) => [
					CommentsBulkActionsOverflowItem(h, menu, {
						key: 'comments-overflow',
						state: commentsState,
						onPicked: (action) => Msg.PickedCommentsAction({ action }),
					}),
				],
			},
			{
				key: 'artifact-actions',
				placement: 'trailing',
				items: [{ value: 'artifact-actions', label: 'Artifact actions' }],
				inline: DropdownMenu(h, {
					key: 'artifact-actions',
					props: { items: entryItems, align: 'end' },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: pickedArtifactAction,
					},
					view: (menu) =>
						h.div.class('contents').children(
							DropdownMenuContent(h, menu, { children: artifactActionItems(menu) }),
							DropdownMenuTrigger(
								menu,
								Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
									.attr('id', h.id('share-artifact-trigger', 'artifact-actions'))
									.attr('aria-label', 'Artifact actions'),
							).children(
								Icon(h, 'Share', Share, {
									class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
								}),
							),
						),
				}),
				overflow: (menu) => [
					DropdownMenuSub(h, {
						key: 'artifact-actions',
						props: { items: entryItems, parentItem: 'artifact-actions' },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: pickedArtifactAction,
						},
						view: (sub) =>
							h.div.children(
								DropdownMenuSubTrigger(h, menu, sub, {
									value: 'artifact-actions',
									children: ['Artifact actions'],
								}),
								DropdownMenuSubContent(h, sub, { children: artifactActionItems(sub) }),
							),
					}),
				],
			},
		)

		const fullscreenLabel = fullscreen ? 'Exit fullscreen' : 'Fullscreen'
		const fullscreenAction = Tooltip(h, {
			key: 'fullscreen',
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { variant: 'ghost', size: 'icon', class: fullscreen ? 'h-8 w-8' : 'h-6 w-6' })
						.on('click', () => (fullscreen ? Msg.ClickedExitFullscreen() : Msg.ClickedEnterFullscreen()))
						.attr('aria-label', fullscreenLabel),
				).children(
					fullscreen
						? Icon(h, 'Shrink', Shrink, { class: 'h-4 w-4 text-accent' })
						: Icon(h, 'Expand', Expand, {
								class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
							}),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children(`${fullscreenLabel} `, KeyboardShortcut(h).children('f')),
						],
					}),
				),
		})

		const header = h.div.class('@container shrink-0 border-b').children(
			h.div
				.attrs({ 'data-tauri-drag-region': fullscreen ? 'true' : undefined })
				.class(
					cn(
						'flex h-12 items-center gap-2 px-3 py-2',
						fullscreen && hasMacWindowControls() && MAC_WINDOW_CONTROLS_INSET_WIDE_CLASS,
					),
				)
				.children(
					fullscreen
						? null
						: Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6 shrink-0' })
								.on('click', () => Msg.ClickedBack())
								.attr('aria-label', 'Back to artifact list')
								.children(Icon(h, 'ChevronLeft', ChevronLeft, { class: 'h-4 w-4' })),
					fields.isDeleted
						? h.div.class('flex items-center gap-2 min-w-0 flex-1').children(
								h.span
									.class('truncate text-sm font-medium')
									.attr('title', fields.fileName)
									.children(fields.fileName),
								h.span.class('text-xs text-muted-foreground shrink-0').children('(deleted)'),
								Button(h, { variant: 'outline', size: 'sm', class: 'h-6 px-2 shrink-0' })
									.on('click', () => Msg.ClickedRestore())
									.attr('aria-label', 'Restore artifact')
									.children(
										Icon(h, 'RotateCcw', RotateCcw, { class: 'h-3.5 w-3.5 mr-1' }),
										'Restore',
									),
							)
						: null,
					ArtifactActionTray(h, {
						actions,
						overflowOrder: ARTIFACT_ACTION_OVERFLOW_ORDER,
						optionalLeading: fields.isDeleted
							? undefined
							: ArtifactSwitcherPopover(h, {
									props: {
										artifacts: props.artifacts,
										selectedArtifactId: artifactId,
										commentCounts,
										toggleHotkeyScopes: fullscreen ? searchScopes : SWITCHER_TOGGLE_SCOPES,
									},
									onEmit: { RequestedSelectArtifact: ({ id }) => Msg.PickedArtifact({ id }) },
								}),
						fixedAction: fullscreenAction,
						size: fullscreen ? 'default' : 'sm',
						onOverflowPicked: (value) => Msg.PickedOverflowItem({ value }),
					}),
				),
		)

		return ArtifactSearch(h, {
			props: {
				open: model.searchOpen,
				content: fields.content,
				activeTab: state.searchTab,
				rendererKind: state.rendererKind,
				editor: model.editor,
				structuredSearch: model.structuredHandle,
				contentContainer: model.scrollContainer?.closest<HTMLElement>(FOCUS_SURFACE) ?? null,
				step: model.searchStep,
			},
			onEmit: { Navigated: () => Msg.NavigatedSearch(), RequestedClose: () => Msg.RequestedCloseSearch() },
			view: (artifactSearch) =>
				SidebarArtifactFocusSurface(h, { fullscreen }).children(
					header,
					h.div.class('@container flex min-h-0 flex-1 flex-col').children(
						state.effectiveViewMode === 'diff'
							? h.div.class('flex min-h-10 shrink-0 items-center px-3 py-2').children(
									ArtifactVersionSelectors(h, {
										model: model.versions,
										showLineCounts: true,
										onSourceChange: (id) => Msg.PickedVersionSource({ id }),
										onDestinationChange: (id) => Msg.PickedVersionDestination({ id }),
									}),
								)
							: null,
						h.div.class('relative min-h-0 flex-1').children(
							// Keep this scroll node and the viewer subtree stable across presentation changes.
							h.div
								.class('absolute inset-0 overflow-auto')
								.onMount(
									CaptureScrollContainer().pipe(
										Mount.map((scrollContainer) =>
											Msg.CapturedScrollContainer({ scrollContainer }),
										),
									),
								)
								.children(
									ArtifactViewerSurface(h, {
										props: {
											mode: props.sessionPresentation?.mode,
											artifactId,
											taskId: props.taskId,
											resourceOwnerUserId: fields.resourceOwnerUserId,
											organizationId: model.userInfo.dbOrganizationId,
											currentUserId: model.userInfo.userId,
											displayMode: fullscreen ? 'fullscreen' : 'sidebar',
											content: fields.content,
											fileName: fields.fileName,
											imageUrl: model.downloadUrl,
											iframeRenderKey: fields.lastUpdatedAt,
											storageType: fields.storageType,
											tabValue: effectiveViewMode,
											noBorder: true,
											showHotkeyHints: false,
											hideHeader: true,
											compactCommentGutter: !fullscreen,
											pendingScrollCommentId: props.pendingScrollCommentId,
											searchEnabled: true,
											canToggleSearch: true,
											searchQuery: artifactSearch.query,
											searchCurrentMatch: artifactSearch.searchCurrentMatch,
											structuredSearch: model.structuredSearch,
											shouldIgnoreMouseEvent: () =>
												shouldIgnoreMouseEvent(model.keyboardNavigation),
											versionDiff: model.versions,
										},
										onEmit: toViewerEvent,
									}),
								),
							artifactSearch.isOpen
								? h.div.class('absolute top-2 right-3 z-10').children(
										ArtifactSearchBar(h, {
											query: artifactSearch.query,
											totalMatches: artifactSearch.totalMatches,
											currentIndex: artifactSearch.currentIndex,
											parts: artifactSearch,
										}),
									)
								: null,
						),
					),
				),
		})
	},
})
