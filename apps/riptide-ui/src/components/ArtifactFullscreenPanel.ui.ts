import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { ArtifactSearchBar } from '@humanlayer/ui/components/artifact-search-bar.ui'
import {
	getArtifactViewerViewOptions,
	isArtifactSearchEnabled,
	type ArtifactViewMode,
	type ArtifactViewerViewOption,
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
import { createJsonArtifactSearchHandle } from '@humanlayer/ui/components/json-artifact/json-artifact-view.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import {
	getArtifactRendererKind,
	isJsonlFile,
	isRenderedArtifactFile,
	isStructuredArtifactFile,
} from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { ArtifactSearch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import type { Editor } from '@tiptap/react'
import { Effect, Predicate, Queue, Schema, Stream } from 'effect'
import { Search, Share, Shrink } from 'lucide'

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
import { appHotkeyStream, hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { listenForArtifactFullscreenExit } from '@/hooks/hotkeys/artifact-fullscreen-hotkeys'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { artifactCommentCounts, openCommentRowsStream } from '@/hooks/live-queries/useArtifactCommentCounts.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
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
import { resolveArtifactViewerMode } from '@/lib/artifact-viewer-mode'
import { hasMacWindowControls, MAC_WINDOW_CONTROLS_INSET_WIDE_CLASS } from '@/lib/tauri-chrome'
import { isTauri } from '@/lib/utils'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

// The port of `ArtifactFullscreenPanel`: the fullscreen artifact viewer with its header (switcher, action tray, exit button) outside the viewer so comment
// positions line up with the content.
//
//   ArtifactFullscreenPanel(h, {
//     props: { artifactId, taskId, resourceOwnerUserId?, artifact, artifacts, imageUrl, viewMode },
//     onEmit: { RequestedViewMode: ({ mode }) => msg, RequestedSelectArtifact: ({ id }) => msg, RequestedClose: () => msg },
//   })
//
// What differs from React:
//   - `isOwner` and `hideShareableLinkOption` were never read, so they are not props.
//   - The refs are mounts that report their element (`CapturedContainer`, `CapturedScrollContainer`) and the viewer's `CreatedEditor` event.
//   - `structuredSearchRef` is the search owner's query and match index, passed to the viewer as `structuredSearch`.
//   - The Ctrl+G / Shift+Ctrl+G hotkeys raise the search owner's `step` prop (a parent cannot message a headless child).
//   - The share menu and the comments menu draw their popups inside one `display: contents` element, as the tray's action wrapper is not theirs to change.
//   - The `viewOptions` diff entry is never disabled: React's `versionDiff === undefined` was always false.

// react-hotkeys-hook's `mod` token matches either Meta or Ctrl, so we pick the platform key explicitly to avoid Ctrl+F/Ctrl+G firing on macOS.
const IS_MAC = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
const FIND_HOTKEY = IS_MAC ? 'meta+f' : 'ctrl+f'
const FIND_NEXT_HOTKEY = IS_MAC ? 'meta+g' : 'ctrl+g'
const FIND_PREV_HOTKEY = IS_MAC ? 'shift+meta+g' : 'shift+ctrl+g'

const SCOPE = HOTKEY_SCOPES.ARTIFACT_FULLSCREEN
const AREA = FOCUSED_AREAS.RIGHT_PANE

export interface ArtifactInfo {
	id: string
	content?: string | null
	file_name?: string | null
	task_slug?: string | null
	storage_type?: string | null
	last_updated_at?: bigint | null
	share_key?: string | null
	share_enabled?: boolean | null
}

type Threads = BulkActionsProps['threads']
type UserLookup = NonNullable<BulkActionsProps['userLookup']>
type CommentRows = ReadonlyArray<{ readonly artifact_id: string }>

const getFullscreenArtifactFields = (artifact: ArtifactInfo | null) => {
	const fileName = artifact?.file_name ?? ''
	const taskSlug = artifact?.task_slug ?? ''
	return {
		content: artifact?.content ?? '',
		fileName,
		filePath: taskSlug && fileName ? `.humanlayer/tasks/${taskSlug}/${fileName}` : fileName || undefined,
		storageType: artifact?.storage_type ?? undefined,
		lastUpdatedAt: artifact?.last_updated_at?.toString(),
		shareKey: artifact?.share_key ?? undefined,
		shareEnabled: artifact?.share_enabled ?? false,
	}
}

const getFullscreenViewModes = (isReviewMode: boolean): ArtifactViewMode[] =>
	isReviewMode ? ['rendered', 'raw', 'diff'] : ['rendered', 'raw']

const getFullscreenActiveViewMode = (viewMode: ArtifactViewMode, isReviewMode: boolean): ArtifactViewMode =>
	viewMode === 'diff' && !isReviewMode ? 'rendered' : viewMode

export const ArtifactFullscreenPanelProps = Schema.Struct({
	artifactId: Schema.String,
	taskId: Schema.String,
	resourceOwnerUserId: Schema.optional(Schema.String),
	artifact: opaque<ArtifactInfo | null>(),
	/** All artifacts available on the host surface, for the header switcher. */
	artifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	imageUrl: Schema.NullOr(Schema.String),
	viewMode: opaque<ArtifactViewMode>(),
})
type Props = typeof ArtifactFullscreenPanelProps.Type

export const ArtifactFullscreenPanelEvents = UiSchema.TaggedEnum({
	/** `onViewModeChange`. */
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	/** `onArtifactSelect`. */
	RequestedSelectArtifact: { id: Schema.String },
	/** `onClose`. */
	RequestedClose: {},
})

const ArtifactFullscreenPanelMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ChangedCommentRows: { rows: opaque<CommentRows>() },
	ChangedVersions: { versions: opaque<ArtifactVersionsState>() },
	ChangedWorkingDirectory: { directory: Schema.NullOr(Schema.String) },
	ChangedComments: { comments: opaque<ArtifactComment[]>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedCanAppend: { canAppend: Schema.Boolean },
	CapturedContainer: { container: opaque<HTMLElement>() },
	CapturedScrollContainer: { scrollContainer: opaque<HTMLElement>() },
	CreatedEditor: { editor: opaque<Editor>() },
	EndedKeyboardNavigation: { generation: Schema.Number },
	NavigatedSearch: {},
	RequestedCloseSearch: {},
	RequestedToggleSearch: {},
	ClickedToggleSearch: {},
	ClickedToggleVersion: {},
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
})
const Msg = ArtifactFullscreenPanelMessage
type Message = typeof Msg.Type
type Events = typeof WiredArtifactViewerEvents.Type

const Model = Schema.Struct({
	// `useUserInfo()`.
	userInfo: opaque<UserInfoState>(),
	// `useArtifactViewerStore((state) => !!state.forceLegacyViewerByArtifactId[artifactId])`.
	forceLegacyViewer: Schema.Boolean,
	// The org's open comment rows: `useArtifactCommentCounts` scopes them to the shown artifacts in the view.
	commentRows: opaque<CommentRows>(),
	// `useArtifactVersions(...)`.
	versions: opaque<ArtifactVersionsState>(),
	// `useLocalTaskArtifactDirectory(taskId)` of the share menu.
	workingDirectory: Schema.NullOr(Schema.String),
	// `useWiredCommentsBulkActions`: the unresolved threads, the members that name their authors, and whether the input editor can take text.
	threads: opaque<Threads>(),
	userLookup: opaque<UserLookup>(),
	canAppend: Schema.Boolean,
	// `editorRef.current`, `structuredSearchRef.current`, `containerRef.current` and `artifactScrollRef.current`.
	editor: Schema.NullOr(opaque<Editor>()),
	// The search owner's `next()` / `previous()` for the find hotkeys: raise `id` for each request.
	searchStep: Schema.Struct({ id: Schema.Number, direction: Schema.Literals(['next', 'previous']) }),
	container: Schema.NullOr(opaque<HTMLElement>()),
	scrollContainer: Schema.NullOr(opaque<HTMLElement>()),
	// `useArtifactSearch`'s `isOpen`, which the search owner takes as a prop.
	searchOpen: Schema.Boolean,
	// `useKeyboardNavigationProtection()`.
	keyboardNavigation: Schema.Struct({ navigating: Schema.Boolean, generation: Schema.Number }),
})
type PanelModel = typeof Model.Type

// An empty comparison: what `useArtifactVersions` returned before its list loaded.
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

// What the render and the hotkeys both need from the props and the Model.
const deriveState = (props: Props, model: PanelModel) => {
	const fields = getFullscreenArtifactFields(props.artifact)
	const viewerMode = resolveArtifactViewerMode({
		artifactId: props.artifactId,
		fileName: fields.fileName,
		forceLegacyViewer: model.forceLegacyViewer,
		commentContext: {
			taskId: props.taskId,
			resourceOwnerUserId: props.resourceOwnerUserId,
			organizationId: model.userInfo.dbOrganizationId,
			userId: model.userInfo.userId,
		},
	})
	const isReviewMode = viewerMode.kind === 'review'
	const activeViewMode = getFullscreenActiveViewMode(props.viewMode, isReviewMode)
	const searchTab = activeViewMode === 'diff' ? 'rendered' : activeViewMode
	const viewOptions: ArtifactViewerViewOption[] = getArtifactViewerViewOptions(fields.fileName, isReviewMode).map(
		(option) => (option.value === 'diff' ? { ...option, disabled: false } : option),
	)
	return {
		fields,
		viewerMode,
		isReviewMode,
		activeViewMode,
		viewModes: getFullscreenViewModes(isReviewMode),
		viewOptions,
		supportsRenderedView: isRenderedArtifactFile(fields.fileName),
		hostViewerHotkeysEnabled: !viewerMode.reviewHotkeys || activeViewMode !== 'rendered',
		effectiveSearchEnabled:
			activeViewMode !== 'diff' && isArtifactSearchEnabled(fields.fileName, fields.storageType),
		searchTab,
		rendererKind: getArtifactRendererKind(fields.fileName, searchTab),
	}
}

const CaptureContainer = Mount.make('app/artifact-fullscreen/CaptureContainer', {}, (node: HTMLDivElement) =>
	Effect.succeed(node),
)
const CaptureScrollContainer = Mount.make(
	'app/artifact-fullscreen/CaptureScrollContainer',
	{},
	(node: HTMLDivElement) => Effect.succeed(node),
)

// `getScrollContainer`: the scroll div, or the first `.overflow-auto` below the panel.
const ScrollArtifact = Command.make(
	'app/artifact-fullscreen/ScrollArtifact',
	{
		args: {
			scrollContainer: opaque<HTMLElement | null>(),
			container: opaque<HTMLElement | null>(),
			target: Schema.Literals(['down', 'up', 'bottom', 'top']),
		},
	},
	({ scrollContainer, container, target }) =>
		Effect.sync(() => {
			const element = scrollContainer ?? container?.querySelector<HTMLElement>('.overflow-auto') ?? null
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

const RUNNABLE_ACTIONS = ['copy-contents', 'share', 'open-in-editor', 'copy-path', 'copy-relative-path'] as const
const RunnableAction = Schema.Literals(RUNNABLE_ACTIONS)

const runnableActionOf = (value: string): Exclude<ArtifactActionValue, 'delete'> | undefined =>
	RUNNABLE_ACTIONS.find((action) => action === value)

const RunArtifactMenuAction = Command.make(
	'app/artifact-fullscreen/RunArtifactMenuAction',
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
			sharingSource: 'artifact-fullscreen',
		}).pipe(Effect.as(Component.noop)),
)

const ToggleArtifactViewerVersion = Command.make(
	'app/artifact-fullscreen/ToggleArtifactViewerVersion',
	{ args: { artifactId: Schema.String, forceLegacyViewer: Schema.Boolean } },
	({ artifactId, forceLegacyViewer }) =>
		Effect.sync(() => {
			toggleArtifactViewerVersion(artifactId, forceLegacyViewer)
		}).pipe(Effect.as(Component.noop)),
)

const SelectVersionSource = Command.make(
	'app/artifact-fullscreen/SelectVersionSource',
	{ args: { artifactId: Schema.String, destinationId: Schema.String, id: Schema.String } },
	({ artifactId, destinationId, id }) =>
		selectVersionSource(artifactId, destinationId, id).pipe(Effect.as(Component.noop)),
)

const SelectVersionDestination = Command.make(
	'app/artifact-fullscreen/SelectVersionDestination',
	{ args: { artifactId: Schema.String, sourceId: Schema.NullOr(Schema.String), id: Schema.String } },
	({ artifactId, sourceId, id }) =>
		selectVersionDestination(artifactId, sourceId, id).pipe(Effect.as(Component.noop)),
)

const RetryArtifactVersions = Command.make(
	'app/artifact-fullscreen/RetryArtifactVersions',
	{ args: { artifactId: Schema.String, sourceId: Schema.NullOr(Schema.String), destinationId: Schema.String } },
	({ artifactId, sourceId, destinationId }) =>
		retryArtifactVersions(artifactId, sourceId, destinationId).pipe(Effect.as(Component.noop)),
)

const nextViewMode = (
	direction: 'previous' | 'next',
	state: ReturnType<typeof deriveState>,
): ArtifactViewMode | undefined => {
	const { viewModes, activeViewMode, supportsRenderedView } = state
	const currentIndex = viewModes.indexOf(activeViewMode)
	if (direction === 'previous') {
		const previousIndex = currentIndex > 0 ? currentIndex - 1 : viewModes.length - 1
		return viewModes[supportsRenderedView ? previousIndex : viewModes.length - 1]
	}
	const nextIndex = currentIndex < viewModes.length - 1 ? currentIndex + 1 : 0
	return viewModes[!supportsRenderedView && nextIndex < viewModes.length - 1 ? viewModes.length - 1 : nextIndex]
}

const toViewerEvent = (event: Events): Message | undefined =>
	WiredArtifactViewerEvents.match(event, {
		RequestedViewMode: ({ mode }): Message | undefined => Msg.PickedViewMode({ mode }),
		RequestedSearchToggle: (): Message | undefined => Msg.RequestedToggleSearch(),
		RequestedExpand: (): Message | undefined => undefined,
		RequestedCollapse: (): Message | undefined => undefined,
		RequestedClose: (): Message | undefined => undefined,
		RequestedFullscreen: (): Message | undefined => undefined,
		CreatedEditor: ({ editor }): Message | undefined => Msg.CreatedEditor({ editor }),
		RegisteredPresentationHandle: (): Message | undefined => undefined,
		PickedVersionSource: ({ id }): Message | undefined => Msg.PickedVersionSource({ id }),
		PickedVersionDestination: ({ id }): Message | undefined => Msg.PickedVersionDestination({ id }),
		RequestedVersionRetry: (): Message | undefined => Msg.RequestedVersionRetry(),
		FinishedCommentScroll: (): Message | undefined => undefined,
	})

export const ArtifactFullscreenPanel = Html.component({
	name: 'ArtifactFullscreenPanel',
	props: ArtifactFullscreenPanelProps,
	model: Model,
	message: ArtifactFullscreenPanelMessage,
	events: ArtifactFullscreenPanelEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		userInfo: initialUserInfo,
		forceLegacyViewer: !!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[props.artifactId],
		commentRows: [],
		versions: emptyVersions(props.artifact?.content ?? ''),
		workingDirectory: null,
		threads: [],
		userLookup: new Map<string, { displayName?: string }>(),
		canAppend: useSessionInputStore.getState().appendToEditor !== null,
		editor: null,
		searchStep: { id: 0, direction: 'next' },
		container: null,
		scrollContainer: null,
		searchOpen: false,
		keyboardNavigation: initKeyboardNavigationProtection,
	}),
	update: {
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ChangedCommentRows: ($, { rows }) => $.evolve({ commentRows: rows }),
		ChangedVersions: ($, { versions }) => $.evolve({ versions }),
		ChangedWorkingDirectory: ($, { directory }) => $.evolve({ workingDirectory: directory }),
		ChangedComments: ($, { comments }) => $.evolve({ threads: unresolvedThreadsOf(comments) }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ userLookup: bulkActionsUserLookupOf(members.membersMap) }),
		ChangedCanAppend: ($, { canAppend }) => $.evolve({ canAppend }),
		CapturedContainer: ($, { container }) => $.evolve({ container }),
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
					artifactId: $.props.artifactId,
					forceLegacyViewer: $.model.forceLegacyViewer,
				}),
			),
		ClickedExitFullscreen: ($) => $.emit(ArtifactFullscreenPanelEvents.RequestedClose()),
		PressedExitFullscreen: ($) => $.emit(ArtifactFullscreenPanelEvents.RequestedClose()),
		PressedScrollDown: ($) =>
			$.run(
				ScrollArtifact.make({
					scrollContainer: $.model.scrollContainer,
					container: $.model.container,
					target: 'down',
				}),
			),
		PressedScrollUp: ($) =>
			$.run(
				ScrollArtifact.make({
					scrollContainer: $.model.scrollContainer,
					container: $.model.container,
					target: 'up',
				}),
			),
		PressedScrollToBottom: ($) =>
			$.run(
				ScrollArtifact.make({
					scrollContainer: $.model.scrollContainer,
					container: $.model.container,
					target: 'bottom',
				}),
			),
		PressedScrollToTop: ($) =>
			$.run(
				ScrollArtifact.make({
					scrollContainer: $.model.scrollContainer,
					container: $.model.container,
					target: 'top',
				}),
			),
		PressedPreviousViewMode: ($) => {
			const mode = nextViewMode('previous', deriveState($.props, $.model))
			return mode === undefined ? $.model : $.emit(ArtifactFullscreenPanelEvents.RequestedViewMode({ mode }))
		},
		PressedNextViewMode: ($) => {
			const mode = nextViewMode('next', deriveState($.props, $.model))
			return mode === undefined ? $.model : $.emit(ArtifactFullscreenPanelEvents.RequestedViewMode({ mode }))
		},
		PressedFind: ($) =>
			deriveState($.props, $.model).effectiveSearchEnabled ? $.evolve({ searchOpen: (open) => !open }) : $.model,
		PressedFindNext: ($) => $.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'next' as const }) }),
		PressedFindPrevious: ($) =>
			$.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'previous' as const }) }),
		PickedViewMode: ($, { mode }) => $.emit(ArtifactFullscreenPanelEvents.RequestedViewMode({ mode })),
		PickedArtifact: ($, { id }) => $.emit(ArtifactFullscreenPanelEvents.RequestedSelectArtifact({ id })),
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
						artifactId: $.props.artifactId,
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
					artifactId: $.props.artifactId,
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
				commands.push(ResolveAllComments.make({ artifactId: $.props.artifactId }))
			}
			return commands.length === 0 ? $.model : $.run(...commands)
		},
		PickedVersionSource: ($, { id }) =>
			$.run(
				SelectVersionSource.make({
					artifactId: $.props.artifactId,
					destinationId: $.model.versions.destinationId,
					id,
				}),
			),
		PickedVersionDestination: ($, { id }) =>
			$.run(
				SelectVersionDestination.make({
					artifactId: $.props.artifactId,
					sourceId: $.model.versions.sourceId,
					id,
				}),
			),
		RequestedVersionRetry: ($) =>
			$.run(
				RetryArtifactVersions.make({
					artifactId: $.props.artifactId,
					sourceId: $.model.versions.sourceId,
					destinationId: $.model.versions.destinationId,
				}),
			),
	},
	subscriptions: ({ props, model }) => {
		const state = deriveState(props, model)
		const scopeOptions = { scopes: [SCOPE], area: AREA } as const
		const findOptions = {
			scopes: [SCOPE],
			enableOnFormTags: true,
			enableOnContentEditable: true,
			preventDefault: true,
		} as const
		return [
			// `<HotkeyScopeBoundary scope={ARTIFACT_FULLSCREEN}>`.
			Subscription.make('scope', hotkeyScopeStream({ scope: SCOPE, componentName: 'ArtifactFullscreenPanel' })),
			Subscription.make(
				'user-info',
				userInfoStream().pipe(Stream.map((userInfo) => Msg.ChangedUserInfo({ userInfo }))),
			),
			Subscription.make('force-legacy-viewer', [props.artifactId], ([artifactId]) =>
				zustandStream(
					useArtifactViewerStore,
					(store) => !!store.forceLegacyViewerByArtifactId[artifactId],
				).pipe(Stream.map((forceLegacyViewer) => Msg.ChangedForceLegacyViewer({ forceLegacyViewer }))),
			),
			Subscription.make(
				'comment-rows',
				openCommentRowsStream().pipe(Stream.map((rows) => Msg.ChangedCommentRows({ rows }))),
			),
			Subscription.make(
				'versions',
				[props.artifactId, state.fields.content, state.isReviewMode && state.activeViewMode === 'diff'],
				([artifactId, currentContent, enabled]) =>
					artifactVersionsStream({ artifactId, currentContent, enabled }).pipe(
						Stream.map((versions) => Msg.ChangedVersions({ versions })),
					),
			),
			Subscription.make('working-directory', [props.taskId], ([taskId]) =>
				localTaskArtifactDirectoryStream(taskId).pipe(
					Stream.map((directory) => Msg.ChangedWorkingDirectory({ directory })),
				),
			),
			Subscription.make('comments', [props.artifactId], ([artifactId]) =>
				artifactCommentsStream(artifactId).pipe(Stream.map((comments) => Msg.ChangedComments({ comments }))),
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
			model.keyboardNavigation.navigating &&
				Subscription.make('keyboard-navigation', [model.keyboardNavigation.generation], ([generation]) =>
					keyboardNavigationEndStream().pipe(Stream.map(() => Msg.EndedKeyboardNavigation({ generation }))),
				),
			// `useEffect(() => listenForArtifactFullscreenExit(onClose), [onClose])`.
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
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:j',
					appHotkeyStream('j', scopeOptions).pipe(Stream.map(() => Msg.PressedScrollDown())),
				),
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:k',
					appHotkeyStream('k', scopeOptions).pipe(Stream.map(() => Msg.PressedScrollUp())),
				),
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:shift+g',
					appHotkeyStream('shift+g', scopeOptions).pipe(Stream.map(() => Msg.PressedScrollToBottom())),
				),
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:g>g',
					appHotkeyStream('g>g', { ...scopeOptions, preventDefault: true }).pipe(
						Stream.map(() => Msg.PressedScrollToTop()),
					),
				),
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:h',
					appHotkeyStream('h', scopeOptions).pipe(Stream.map(() => Msg.PressedPreviousViewMode())),
				),
			state.hostViewerHotkeysEnabled &&
				Subscription.make(
					'hotkey:l',
					appHotkeyStream('l', scopeOptions).pipe(Stream.map(() => Msg.PressedNextViewMode())),
				),
			isTauri() &&
				Subscription.make(
					'hotkey:find',
					appHotkeyStream(FIND_HOTKEY, findOptions).pipe(Stream.map(() => Msg.PressedFind())),
				),
			isTauri() &&
				state.effectiveSearchEnabled &&
				model.searchOpen &&
				Subscription.make(
					'hotkey:find-next',
					appHotkeyStream(FIND_NEXT_HOTKEY, findOptions).pipe(Stream.map(() => Msg.PressedFindNext())),
				),
			isTauri() &&
				state.effectiveSearchEnabled &&
				model.searchOpen &&
				Subscription.make(
					'hotkey:find-previous',
					appHotkeyStream(FIND_PREV_HOTKEY, findOptions).pipe(Stream.map(() => Msg.PressedFindPrevious())),
				),
		]
	},
	view: (h, model) => {
		const props = h.props
		const state = deriveState(props, model)
		const { fields, viewerMode, activeViewMode, viewOptions } = state
		const commentCounts = artifactCommentCounts(model.commentRows, props.artifacts)
		const versionAction = artifactViewerVersionActionOf(model.forceLegacyViewer, viewerMode.canSwitchVersion)
		const commentsState = commentsBulkActionsStateOf(model.threads, model.canAppend)
		const entries = artifactActionsMenuEntries({
			artifactId: props.artifactId,
			filePath: fields.filePath,
			workingDirectory: model.workingDirectory,
			content: fields.content,
		})
		const entryItems = entries.flatMap((entry) =>
			Predicate.isTagged(entry, 'Item') ? [{ value: entry.value, label: entry.label }] : [],
		)
		const pickedArtifactAction = ({ value }: { readonly value: string }) => Msg.PickedArtifactAction({ value })
		const viewModeItems = viewOptions.map((option) => ({
			value: option.value,
			label: option.label.charAt(0) + option.label.slice(1).toLowerCase(),
			disabled: option.disabled,
			checked: option.value === activeViewMode,
		}))

		const artifactActionItems = (menu: Parameters<typeof DropdownMenuItem>[1]) =>
			ArtifactActionsMenuItems(entries, {
				item: (entry, key) =>
					DropdownMenuItem(h, menu, { value: entry.value, children: [entry.label] }).key(key),
				separator: (key) => DropdownMenuSeparator(h, menu).key(key),
			})

		const actions: ArtifactActionTrayAction<Message>[] = [
			{
				key: 'view-mode',
				placement: 'leading',
				items: [{ value: 'view-mode', label: 'View mode' }],
				inline: h.div.class('flex items-center gap-2 self-stretch').children(
					h.div.class('h-4 w-px bg-border'),
					ArtifactViewerTabs(h, {
						value: activeViewMode,
						onValueChange: (mode) => Msg.PickedViewMode({ mode }),
						fileName: fields.fileName,
						size: 'default',
						variant: 'underline',
						views: viewOptions,
					}),
				),
				overflow: (menu) => [
					DropdownMenuSub(h, {
						key: 'view-mode',
						props: { items: viewModeItems, parentItem: 'view-mode' },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) =>
								viewOptions.some((option) => option.value === value)
									? Msg.PickedViewMode({ mode: value as ArtifactViewMode })
									: undefined,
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
			},
		]

		if (state.effectiveSearchEnabled) {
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
								class: cn('h-8 w-8', model.searchOpen && 'bg-accent text-accent-foreground'),
							})
								.on('click', () => Msg.ClickedToggleSearch())
								.attr('aria-label', 'Search in artifact')
								.attr('aria-pressed', String(model.searchOpen)),
						).children(
							Icon(h, 'Search', Search, { class: 'h-4 w-4' }),
							TooltipContent(h, tooltip, {
								children: [
									h.p
										.class('flex items-center gap-1')
										.children('Search ', KeyboardShortcut(h).children(IS_MAC ? '⌘+F' : 'Ctrl+F')),
								],
							}),
						),
				}),
				overflow: (menu) => [DropdownMenuItem(h, menu, { value: 'search', children: ['Search in artifact'] })],
			})
		}

		actions.push({
			key: 'copy',
			placement: 'trailing',
			items: [{ value: CONTENT_COPY_MENU_VALUE, label: 'Copy artifact contents' }],
			inline: ContentCopyButton(h, { key: 'copy', content: fields.content, class: 'h-8 w-8 [&_svg]:size-4' }),
			overflow: (menu) => [
				DropdownMenuItem(h, menu, { value: CONTENT_COPY_MENU_VALUE, children: ['Copy artifact contents'] }),
			],
		})
		if (versionAction !== null) {
			actions.push({
				key: 'viewer-version',
				placement: 'trailing',
				items: [{ value: 'viewer-version', label: versionAction.label }],
				inline: ArtifactViewerVersionButton(h, {
					key: 'viewer-version',
					action: versionAction,
					class: 'h-8 min-w-8',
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
					class: 'h-8 w-8 [&_svg]:size-4',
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
					props: { items: entryItems, align: 'start' },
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
								Button(h, { variant: 'ghost', size: 'icon', class: 'h-8 w-8' })
									.attr('id', h.id('share-artifact-trigger', 'artifact-actions'))
									.attr('aria-label', 'Share artifact'),
							).children(
								Icon(h, 'Share', Share, {
									class: 'h-4 w-4 text-accent hover:text-accent/80 transition-colors',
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

		const exitFullscreenAction = Tooltip(h, {
			key: 'exit-fullscreen',
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { variant: 'ghost', size: 'icon', class: 'h-8 w-8' })
						.on('click', () => Msg.ClickedExitFullscreen())
						.attr('aria-label', 'Exit fullscreen'),
				).children(
					Icon(h, 'Shrink', Shrink, { class: 'h-4 w-4 text-accent hover:text-accent/80 transition-colors' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children('Exit fullscreen ', KeyboardShortcut(h).children('f')),
						],
					}),
				),
		})

		return ArtifactSearch(h, {
			props: {
				open: model.searchOpen,
				content: fields.content,
				activeTab: state.searchTab,
				rendererKind: state.rendererKind,
				editor: model.editor,
				// The viewer registered its handle only while the rendered JSON tree was drawn.
				structuredSearch:
					state.rendererKind === 'json-tree' && isStructuredArtifactFile(fields.fileName)
						? createJsonArtifactSearchHandle({
								content: fields.content,
								kind: isJsonlFile(fields.fileName) ? 'jsonl' : 'json',
								onChange: () => undefined,
							})
						: null,
				contentContainer: model.container,
				step: model.searchStep,
			},
			onEmit: {
				Navigated: () => Msg.NavigatedSearch(),
				RequestedClose: () => Msg.RequestedCloseSearch(),
			},
			view: (artifactSearch) =>
				h.div
					.class('fixed inset-0 z-50 flex flex-col bg-background')
					.attrs({
						'data-focus-area': FOCUSED_AREAS.RIGHT_PANE,
						'data-right-pane-focus-surface': 'fullscreen',
						tabindex: '-1',
					})
					.onMount(CaptureContainer().pipe(Mount.map((container) => Msg.CapturedContainer({ container }))))
					.children(
						// External header - ensures comment panel positioning aligns with artifact content.
						h.div
							.attr('data-tauri-drag-region', 'true')
							.class(
								cn(
									'flex h-12 items-center justify-between px-4 border-b shrink-0',
									hasMacWindowControls() && MAC_WINDOW_CONTROLS_INSET_WIDE_CLASS,
								),
							)
							.children(
								h.div
									.attr('data-tauri-drag-region', 'true')
									.class('flex min-w-0 flex-1 items-center gap-2 self-stretch')
									.children(
										ArtifactSwitcherPopover(h, {
											props: {
												artifacts: props.artifacts,
												selectedArtifactId: props.artifactId,
												commentCounts,
												toggleHotkeyScopes: [HOTKEY_SCOPES.ARTIFACT_FULLSCREEN],
											},
											onEmit: { RequestedSelectArtifact: ({ id }) => Msg.PickedArtifact({ id }) },
										}),
										ArtifactActionTray(h, {
											actions,
											overflowOrder: ARTIFACT_ACTION_OVERFLOW_ORDER,
											fixedAction: exitFullscreenAction,
											size: 'default',
											onOverflowPicked: (value) => Msg.PickedOverflowItem({ value }),
										}),
									),
							),
						// Content area - the viewer without internal header controls.
						h.div.class('@container flex min-h-0 flex-1 flex-col').children(
							activeViewMode === 'diff'
								? h.div.class('flex min-h-10 shrink-0 items-center px-3 py-2').children(
										ArtifactVersionSelectors(h, {
											model: model.versions,
											showLineCounts: true,
											onSourceChange: (id) => Msg.PickedVersionSource({ id }),
											onDestinationChange: (id) => Msg.PickedVersionDestination({ id }),
										}),
									)
								: null,
							h.div
								.class('min-h-0 flex-1 overflow-auto')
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
											artifactId: props.artifactId,
											taskId: props.taskId,
											resourceOwnerUserId: props.resourceOwnerUserId,
											organizationId: model.userInfo.dbOrganizationId,
											currentUserId: model.userInfo.userId,
											displayMode: 'fullscreen',
											content: fields.content,
											fileName: fields.fileName,
											imageUrl: props.imageUrl,
											iframeRenderKey: fields.lastUpdatedAt,
											storageType: fields.storageType,
											tabValue: activeViewMode,
											noBorder: true,
											showHotkeyHints: false,
											hideHeader: true,
											searchEnabled: state.effectiveSearchEnabled,
											canToggleSearch: true,
											hasSearchBar: artifactSearch.isOpen,
											searchQuery: artifactSearch.query,
											searchCurrentMatch: artifactSearch.searchCurrentMatch,
											structuredSearch:
												state.rendererKind === 'json-tree'
													? {
															query: artifactSearch.query,
															activeIndex: artifactSearch.currentIndex,
														}
													: undefined,
											shouldIgnoreMouseEvent: () =>
												shouldIgnoreMouseEvent(model.keyboardNavigation),
											versionDiff: model.versions,
										},
										onEmit: toViewerEvent,
										slots: {
											search: artifactSearch.isOpen
												? ArtifactSearchBar(h, {
														query: artifactSearch.query,
														totalMatches: artifactSearch.totalMatches,
														currentIndex: artifactSearch.currentIndex,
														parts: artifactSearch,
													})
												: undefined,
										},
									}),
								),
						),
					),
		})
	},
})
