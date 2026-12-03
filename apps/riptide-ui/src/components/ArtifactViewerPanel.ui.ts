import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ArtifactSearchBar } from '@humanlayer/ui/components/artifact-search-bar.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { createJsonArtifactSearchHandle } from '@humanlayer/ui/components/json-artifact/json-artifact-view.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import {
	getArtifactRendererKind,
	isJsonlFile,
	isRenderedArtifactFile,
	isStructuredArtifactFile,
} from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { ArtifactSearch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import type { Editor } from '@tiptap/react'
import { Effect, Predicate, Schema, Stream } from 'effect'
import { Share } from 'lucide'

import { appHotkeyStream, hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import {
	endKeyboardNavigation,
	initKeyboardNavigationProtection,
	keyboardNavigationEndStream,
	startKeyboardNavigation,
} from '@/hooks/useKeyboardNavigationProtection.ui'
import { localTaskArtifactDirectoryStream } from '@/hooks/useLocalTaskArtifactDirectory.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { resolveArtifactViewerMode } from '@/lib/artifact-viewer-mode'

import {
	type ArtifactVersionsState,
	artifactVersionsStream,
	retryArtifactVersions,
	selectVersionDestination,
	selectVersionSource,
} from './artifact-viewer-v2/useArtifactVersions.ui'
import {
	ArtifactActionsMenuItems,
	type ArtifactActionValue,
	artifactActionsMenuEntries,
	runArtifactAction,
} from './ArtifactActionsMenuItems.ui'
import { ArtifactViewerSurface } from './ArtifactViewerSurface.ui'
import { forceLegacyViewerStream } from './ArtifactViewerVersionToggle.ui'
import { focusMainAndReleaseSpatialDomFocus } from './keyboard-focus-transfer'
import { WiredArtifactViewerEvents } from './WiredArtifactViewer.ui'

// The port of `ArtifactViewerPanel`, the slide-out artifact panel: the viewer surface with its search bar, the share menu and
// the panel's hotkeys (h/l view mode, j/k/shift+g scroll, Escape, find, find next, find previous).
//
//   ArtifactViewerPanel(h, { props: { content, size, taskId, fileName?, artifactId?, storageType?, filePath?, view?, canChangeView?,
//                                     canClose?, hotkeyScope?, class?, resourceOwnerUserId? },
//                            onEmit: (event) => msg })   // ChangedSize({ size }), ChangedView({ view }), RequestedClose
// What React took as callbacks: `onSizeChange` is `ChangedSize`, `onViewChange` is `ChangedView` (give `canChangeView: true` when
// React had the callback: without it the panel keeps its own view, as React did), `onClose` is `RequestedClose` (with `canClose: true`).
// `size: 'hidden'` draws nothing and drops the state, as React's outer component did. The unused React props `shareKey`, `shareEnabled`,
// `isOwner` and `hideShareableLinkOption` are not props here.
// The share menu's popup is drawn once at the end of the panel's root: its trigger sits inside the viewer header, out of reach.

// react-hotkeys-hook's `mod` token matches either Meta or Ctrl, so we pick the platform key explicitly to avoid Ctrl+F/Ctrl+G firing on macOS.
const IS_MAC = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
const FIND_HOTKEY = IS_MAC ? 'meta+f' : 'ctrl+f'
const FIND_NEXT_HOTKEY = IS_MAC ? 'meta+g' : 'ctrl+g'
const FIND_PREV_HOTKEY = IS_MAC ? 'shift+meta+g' : 'shift+ctrl+g'

const PanelSize = Schema.Literals(['hidden', 'half', 'full'])
type PanelSizeValue = typeof PanelSize.Type
type ViewMode = ArtifactViewMode

const WIDTH_CLASSES = new Map<PanelSizeValue, string>([
	['hidden', 'w-0 opacity-0'],
	['half', 'w-1/2'],
	['full', 'w-full'],
])

const NO_ARTIFACT_ID = '00000000-0000-4000-8000-000000000000'

export const ArtifactViewerPanelProps = Schema.Struct({
	/** Artifact content to display */
	content: Schema.String,
	/** File name for display and markdown detection */
	fileName: Schema.optional(Schema.String),
	/** Artifact ID for cloud actions */
	artifactId: Schema.optional(Schema.NullOr(Schema.String)),
	/** Storage type of the artifact ('postgres' | 's3') */
	storageType: Schema.optional(Schema.String),
	/** File path relative to working directory */
	filePath: Schema.optional(Schema.String),
	size: PanelSize,
	/** Optional: controlled view mode */
	view: Schema.optional(opaque<ViewMode>()),
	/** React's `onViewChange !== undefined`. */
	canChangeView: Schema.optional(Schema.Boolean),
	/** Optional: hotkey scope for panel-specific hotkeys (defaults to ARTIFACT_PANEL) */
	hotkeyScope: Schema.optional(opaque<HotkeyScope>()),
	/** React's `onClose !== undefined`. */
	canClose: Schema.optional(Schema.Boolean),
	/** React's `className`. */
	class: Schema.optional(Schema.String),
	taskId: Schema.String,
	/** Resource owner user ID, required for wired comment support */
	resourceOwnerUserId: Schema.optional(Schema.String),
})
type Props = typeof ArtifactViewerPanelProps.Type

export const ArtifactViewerPanelEvents = UiSchema.TaggedEnum({
	ChangedSize: { size: PanelSize },
	ChangedView: { view: opaque<ViewMode>() },
	RequestedClose: {},
})

const PanelMessage = UiSchema.TaggedEnum({
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ChangedUserInfo: { info: opaque<UserInfoState>() },
	ChangedDownloadUrl: { url: Schema.NullOr(Schema.String) },
	ChangedWorkingDirectory: { directory: Schema.NullOr(Schema.String) },
	ChangedVersions: { versions: opaque<ArtifactVersionsState>() },
	CapturedContainer: { container: opaque<HTMLElement>() },
	CreatedEditor: { editor: opaque<Editor>() },
	PickedView: { view: opaque<ViewMode>() },
	ClickedSearchToggle: {},
	ClickedExpand: {},
	ClickedCollapse: {},
	ClickedClose: {},
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	ClickedVersionRetry: {},
	PickedAction: { value: Schema.String },
	ClosedSearch: {},
	NavigatedSearch: {},
	EndedKeyboardNavigation: { generation: Schema.Number },
	PressedPreviousView: {},
	PressedNextView: {},
	PressedScrollDown: {},
	PressedScrollUp: {},
	PressedScrollBottom: {},
	PressedEscape: {},
	PressedFindNext: {},
	PressedFindPrevious: {},
})
const Msg = PanelMessage
type PanelMessageValue = typeof PanelMessage.Type

const ModelSchema = Schema.Struct({
	// `useState` of the uncontrolled view mode.
	internalView: opaque<ViewMode>(),
	forceLegacyViewer: Schema.Boolean,
	userInfo: opaque<UserInfoState>(),
	// `downloadData?.downloadUrl ?? null` of the S3 download query.
	downloadUrl: Schema.NullOr(Schema.String),
	workingDirectory: Schema.NullOr(Schema.String),
	versionDiff: Schema.NullOr(opaque<ArtifactVersionsState>()),
	// `editorRef.current`, `containerRef.current` and the search's `isOpen`.
	editor: Schema.NullOr(opaque<Editor>()),
	container: Schema.NullOr(opaque<HTMLElement>()),
	searchOpen: Schema.Boolean,
	searchStep: Schema.Struct({ id: Schema.Number, direction: Schema.Literals(['next', 'previous']) }),
	navigation: Schema.Struct({ navigating: Schema.Boolean, generation: Schema.Number }),
})
type Model = typeof ModelSchema.Type

const CaptureContainer = Mount.make('CaptureArtifactViewerPanel', {}, (node: HTMLDivElement) => Effect.succeed(node))

// `getScrollContainer()` and what each scroll hotkey did to it.
const ScrollPanel = Command.make(
	'app/artifact-viewer-panel/ScrollPanel',
	{
		args: {
			container: Schema.NullOr(opaque<HTMLElement>()),
			direction: Schema.Literals(['down', 'up', 'bottom']),
		},
	},
	({ container, direction }) =>
		Effect.sync(() => {
			const scroller = container?.querySelector<HTMLElement>('.overflow-auto') ?? null
			if (direction === 'down') {
				scroller?.scrollBy({ top: 100 })
			}
			if (direction === 'up') {
				scroller?.scrollBy({ top: -100 })
			}
			if (direction === 'bottom') {
				scroller?.scrollTo({ top: scroller.scrollHeight })
			}
			return Component.noop
		}),
)

// The focus `searchApi.closeSearch()` gave the panel, whether or not the search was open.
const FocusPanel = Command.make(
	'app/artifact-viewer-panel/FocusPanel',
	{ args: { container: Schema.NullOr(opaque<HTMLElement>()) } },
	({ container }) =>
		Effect.sync(() => {
			container?.focus()
			return Component.noop
		}),
)

const FocusMain = Command.make('app/artifact-viewer-panel/FocusMain', {}, () =>
	Effect.sync(() => {
		focusMainAndReleaseSpatialDomFocus()
		return Component.noop
	}),
)

const RUNNABLE_ACTIONS = ['copy-contents', 'share', 'open-in-editor', 'copy-path', 'copy-relative-path'] as const
const RunnableAction = Schema.Literals(RUNNABLE_ACTIONS)

const runnableActionOf = (value: string): Exclude<ArtifactActionValue, 'delete'> | undefined =>
	RUNNABLE_ACTIONS.find((action) => action === value)

const RunArtifactMenuAction = Command.make(
	'app/artifact-viewer-panel/RunArtifactMenuAction',
	{
		args: {
			value: RunnableAction,
			artifactId: Schema.optional(Schema.NullOr(Schema.String)),
			filePath: Schema.optional(Schema.String),
			content: Schema.String,
			workingDirectory: Schema.NullOr(Schema.String),
		},
	},
	({ value, artifactId, filePath, content, workingDirectory }) =>
		runArtifactAction(value, {
			artifactId,
			filePath,
			content,
			workingDirectory,
			sharingSource: 'legacy-viewer',
		}).pipe(Effect.as(Component.noop)),
)

const VersionCommandArgs = { artifactId: Schema.String }

const PickVersionSource = Command.make(
	'app/artifact-viewer-panel/PickVersionSource',
	{ args: { ...VersionCommandArgs, destinationId: Schema.String, id: Schema.String } },
	({ artifactId, destinationId, id }) =>
		selectVersionSource(artifactId, destinationId, id).pipe(Effect.as(Component.noop)),
)

const PickVersionDestination = Command.make(
	'app/artifact-viewer-panel/PickVersionDestination',
	{ args: { ...VersionCommandArgs, sourceId: Schema.NullOr(Schema.String), id: Schema.String } },
	({ artifactId, sourceId, id }) =>
		selectVersionDestination(artifactId, sourceId, id).pipe(Effect.as(Component.noop)),
)

const RetryVersions = Command.make(
	'app/artifact-viewer-panel/RetryVersions',
	{ args: { ...VersionCommandArgs, sourceId: Schema.NullOr(Schema.String), destinationId: Schema.String } },
	({ artifactId, sourceId, destinationId }) =>
		retryArtifactVersions(artifactId, sourceId, destinationId).pipe(Effect.as(Component.noop)),
)

const scopeOf = (props: Props): HotkeyScope => props.hotkeyScope ?? HOTKEY_SCOPES.ARTIFACT_PANEL

const forceLegacyViewerOf = (artifactId: string | null | undefined) =>
	artifactId ? !!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId] : false

// What React computed on each render from the props and the hooks' values.
const deriveOf = (props: Props, model: Model) => {
	const supportsRenderedView = isRenderedArtifactFile(props.fileName ?? '')
	const viewerMode = resolveArtifactViewerMode({
		artifactId: props.artifactId,
		fileName: props.fileName,
		forceLegacyViewer: model.forceLegacyViewer,
		commentContext: {
			taskId: props.taskId,
			resourceOwnerUserId: props.resourceOwnerUserId,
			organizationId: model.userInfo.dbOrganizationId,
			userId: model.userInfo.userId,
		},
	})
	const selectedView = props.view ?? model.internalView
	const view: ViewMode = supportsRenderedView
		? selectedView === 'diff' && viewerMode.kind !== 'review'
			? 'rendered'
			: selectedView
		: 'raw'
	const viewModes: ViewMode[] = viewerMode.kind === 'review' ? ['rendered', 'raw', 'diff'] : ['rendered', 'raw']
	return {
		supportsRenderedView,
		viewerMode,
		view,
		viewModes,
		hostViewerHotkeysEnabled: !viewerMode.reviewHotkeys || view !== 'rendered',
	}
}

// The `h` hotkey's target.
const previousViewOf = (derived: ReturnType<typeof deriveOf>): ViewMode | undefined => {
	const { view, viewModes, supportsRenderedView } = derived
	const currentIndex = viewModes.indexOf(view)
	const previousIndex = currentIndex > 0 ? currentIndex - 1 : viewModes.length - 1
	// Stay on raw.
	return viewModes[supportsRenderedView ? previousIndex : viewModes.length - 1]
}

// The `l` hotkey's target.
const nextViewOf = (derived: ReturnType<typeof deriveOf>): ViewMode | undefined => {
	const { view, viewModes, supportsRenderedView } = derived
	const currentIndex = viewModes.indexOf(view)
	const nextIndex = currentIndex < viewModes.length - 1 ? currentIndex + 1 : 0
	// Stay on raw.
	const targetIndex = !supportsRenderedView && nextIndex < viewModes.length - 1 ? viewModes.length - 1 : nextIndex
	return viewModes[targetIndex]
}

const allowedHotkeys = (scope: HotkeyScope) => ({ scopes: [scope], area: FOCUSED_AREAS.RIGHT_PANE })

const findHotkeyOptions = (scope: HotkeyScope) => ({
	scopes: [scope],
	enableOnFormTags: true,
	enableOnContentEditable: true,
	preventDefault: true,
})

// What the viewer surface asked for, as the panel's message.
const viewerMessageOf = (event: typeof WiredArtifactViewerEvents.Type): PanelMessageValue | undefined =>
	WiredArtifactViewerEvents.match(event, {
		RequestedViewMode: ({ mode }): PanelMessageValue | undefined => Msg.PickedView({ view: mode }),
		RequestedSearchToggle: (): PanelMessageValue | undefined => Msg.ClickedSearchToggle(),
		RequestedExpand: (): PanelMessageValue | undefined => Msg.ClickedExpand(),
		RequestedCollapse: (): PanelMessageValue | undefined => Msg.ClickedCollapse(),
		RequestedClose: (): PanelMessageValue | undefined => Msg.ClickedClose(),
		RequestedFullscreen: (): PanelMessageValue | undefined => undefined,
		CreatedEditor: ({ editor }): PanelMessageValue | undefined => Msg.CreatedEditor({ editor }),
		RegisteredPresentationHandle: (): PanelMessageValue | undefined => undefined,
		PickedVersionSource: ({ id }): PanelMessageValue | undefined => Msg.PickedVersionSource({ id }),
		PickedVersionDestination: ({ id }): PanelMessageValue | undefined => Msg.PickedVersionDestination({ id }),
		RequestedVersionRetry: (): PanelMessageValue | undefined => Msg.ClickedVersionRetry(),
		FinishedCommentScroll: (): PanelMessageValue | undefined => undefined,
	})

const ArtifactViewerPanelMembers = Html.component({
	name: 'ArtifactViewerPanel',
	props: ArtifactViewerPanelProps,
	model: ModelSchema,
	message: PanelMessage,
	events: ArtifactViewerPanelEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		internalView: isRenderedArtifactFile(props.fileName ?? '') ? 'rendered' : 'raw',
		forceLegacyViewer: forceLegacyViewerOf(props.artifactId),
		userInfo: {
			dbOrganizationId: undefined,
			userId: undefined,
			commitTrackingEnabled: false,
			prTrackingEnabled: false,
			isLoading: false,
		},
		downloadUrl: null,
		workingDirectory: null,
		versionDiff: null,
		editor: null,
		container: null,
		searchOpen: false,
		searchStep: { id: 0, direction: 'next' },
		navigation: initKeyboardNavigationProtection,
	}),
	update: {
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ChangedUserInfo: ($, { info }) => $.evolve({ userInfo: info }),
		ChangedDownloadUrl: ($, { url }) => $.evolve({ downloadUrl: url }),
		ChangedWorkingDirectory: ($, { directory }) => $.evolve({ workingDirectory: directory }),
		ChangedVersions: ($, { versions }) => $.evolve({ versionDiff: versions }),
		CapturedContainer: ($, { container }) => $.evolve({ container }),
		CreatedEditor: ($, { editor }) => $.evolve({ editor }),
		// `setView`: the caller's `onViewChange` when it gave one, else the panel's own state.
		PickedView: ($, { view }) =>
			$.props.canChangeView === true
				? $.emit(ArtifactViewerPanelEvents.ChangedView({ view }))
				: $.evolve({ internalView: view }),
		PressedPreviousView: ($) => {
			const view = previousViewOf(deriveOf($.props, $.model))
			if (view === undefined) {
				return $.model
			}
			return $.props.canChangeView === true
				? $.emit(ArtifactViewerPanelEvents.ChangedView({ view }))
				: $.evolve({ internalView: view })
		},
		PressedNextView: ($) => {
			const view = nextViewOf(deriveOf($.props, $.model))
			if (view === undefined) {
				return $.model
			}
			return $.props.canChangeView === true
				? $.emit(ArtifactViewerPanelEvents.ChangedView({ view }))
				: $.evolve({ internalView: view })
		},
		PressedScrollDown: ($) =>
			$.evolve({}).run(ScrollPanel.make({ container: $.model.container, direction: 'down' })),
		PressedScrollUp: ($) => $.evolve({}).run(ScrollPanel.make({ container: $.model.container, direction: 'up' })),
		PressedScrollBottom: ($) =>
			$.evolve({}).run(ScrollPanel.make({ container: $.model.container, direction: 'bottom' })),
		PressedEscape: ($) => $.evolve({}).run(FocusMain.make({})),
		// `searchApi.toggleSearch`.
		ClickedSearchToggle: ($) => $.evolve({ searchOpen: (open) => !open }),
		PressedFindNext: ($) => $.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'next' as const }) }),
		PressedFindPrevious: ($) =>
			$.evolve({ searchStep: (step) => ({ id: step.id + 1, direction: 'previous' as const }) }),
		ClosedSearch: ($) => $.evolve({ searchOpen: false }),
		NavigatedSearch: ($) => $.evolve({ navigation: startKeyboardNavigation($.model.navigation) }),
		EndedKeyboardNavigation: ($, { generation }) =>
			$.evolve({ navigation: endKeyboardNavigation($.model.navigation, generation) }),
		// `handleExpand` and `handleCollapse`: close the search before transitioning.
		ClickedExpand: ($) =>
			$.props.size === 'full'
				? $.model
				: $.evolve({ searchOpen: false })
						.run(FocusPanel.make({ container: $.model.container }))
						.emit(
							ArtifactViewerPanelEvents.ChangedSize({ size: $.props.size === 'half' ? 'full' : 'half' }),
						),
		ClickedCollapse: ($) =>
			$.props.size === 'hidden'
				? $.model
				: $.evolve({ searchOpen: false })
						.run(FocusPanel.make({ container: $.model.container }))
						.emit(
							ArtifactViewerPanelEvents.ChangedSize({
								size: $.props.size === 'full' ? 'half' : 'hidden',
							}),
						),
		ClickedClose: ($) => $.emit(ArtifactViewerPanelEvents.RequestedClose()),
		PickedVersionSource: ($, { id }) =>
			$.evolve({}).run(
				PickVersionSource.make({
					artifactId: $.props.artifactId ?? NO_ARTIFACT_ID,
					destinationId: $.model.versionDiff?.destinationId ?? 'latest',
					id,
				}),
			),
		PickedVersionDestination: ($, { id }) =>
			$.evolve({}).run(
				PickVersionDestination.make({
					artifactId: $.props.artifactId ?? NO_ARTIFACT_ID,
					sourceId: $.model.versionDiff?.sourceId ?? null,
					id,
				}),
			),
		ClickedVersionRetry: ($) =>
			$.evolve({}).run(
				RetryVersions.make({
					artifactId: $.props.artifactId ?? NO_ARTIFACT_ID,
					sourceId: $.model.versionDiff?.sourceId ?? null,
					destinationId: $.model.versionDiff?.destinationId ?? 'latest',
				}),
			),
		PickedAction: ($, { value }) => {
			const action = runnableActionOf(value)
			if (action === undefined) {
				return $.model
			}
			return $.evolve({}).run(
				RunArtifactMenuAction.make({
					value: action,
					artifactId: $.props.artifactId,
					filePath: $.props.filePath,
					content: $.props.content,
					workingDirectory: $.model.workingDirectory,
				}),
			)
		},
	},
	subscriptions: ({ props, model }) => {
		const derived = deriveOf(props, model)
		const scope = scopeOf(props)
		const hostHotkeys = derived.hostViewerHotkeysEnabled
		const press = (message: PanelMessageValue) => Stream.map(() => message)
		return [
			// `<HotkeyScopeBoundary scope componentName="ArtifactViewerPanel">`.
			Subscription.make('hotkey-scope', [scope], () =>
				hotkeyScopeStream({ scope, componentName: 'ArtifactViewerPanel' }),
			),
			Subscription.make('user-info', userInfoStream().pipe(Stream.map((info) => Msg.ChangedUserInfo({ info })))),
			Subscription.make('force-legacy-viewer', [props.artifactId ?? null], ([artifactId]) =>
				(artifactId === null ? Stream.make(false) : forceLegacyViewerStream(artifactId)).pipe(
					Stream.map((forceLegacyViewer) => Msg.ChangedForceLegacyViewer({ forceLegacyViewer })),
				),
			),
			// `useQuery(queryClient.uploads.downloadUrl.queryOptions(...))`.
			Subscription.make(
				'download-url',
				[props.artifactId ?? null, props.storageType ?? null],
				([artifactId, storageType]) =>
					apiQueryStream(({ queryClient }) => ({
						...queryClient.uploads.downloadUrl.queryOptions({ input: { artifactId: artifactId ?? '' } }),
						enabled: !!artifactId && storageType === 's3',
						staleTime: 45 * 60 * 1000,
						retry: false,
					})).pipe(Stream.map((query) => Msg.ChangedDownloadUrl({ url: query.data?.downloadUrl ?? null }))),
			),
			// `useLocalTaskArtifactDirectory(taskId)` of the share menu's items.
			Subscription.make('working-directory', [props.taskId], ([taskId]) =>
				localTaskArtifactDirectoryStream(taskId).pipe(
					Stream.map((directory) => Msg.ChangedWorkingDirectory({ directory })),
				),
			),
			Subscription.make(
				'versions',
				[
					props.artifactId ?? NO_ARTIFACT_ID,
					props.content,
					derived.viewerMode.kind === 'review' && derived.view === 'diff',
				],
				([artifactId, currentContent, enabled]) =>
					artifactVersionsStream({ artifactId, currentContent, enabled }).pipe(
						Stream.map((versions) => Msg.ChangedVersions({ versions })),
					),
			),
			// The hook's timer: mouse events stay ignored for a moment after each keyboard navigation.
			model.navigation.navigating &&
				Subscription.make('keyboard-navigation', [model.navigation.generation], ([generation]) =>
					keyboardNavigationEndStream().pipe(Stream.map(() => Msg.EndedKeyboardNavigation({ generation }))),
				),
			// View mode hotkeys.
			hostHotkeys &&
				Subscription.make('hotkey-h', [scope], () =>
					appHotkeyStream('h', allowedHotkeys(scope)).pipe(press(Msg.PressedPreviousView())),
				),
			hostHotkeys &&
				Subscription.make('hotkey-l', [scope], () =>
					appHotkeyStream('l', allowedHotkeys(scope)).pipe(press(Msg.PressedNextView())),
				),
			// Scroll hotkeys (no smooth: feels snappier).
			hostHotkeys &&
				Subscription.make('hotkey-j', [scope], () =>
					appHotkeyStream('j', allowedHotkeys(scope)).pipe(press(Msg.PressedScrollDown())),
				),
			hostHotkeys &&
				Subscription.make('hotkey-k', [scope], () =>
					appHotkeyStream('k', allowedHotkeys(scope)).pipe(press(Msg.PressedScrollUp())),
				),
			hostHotkeys &&
				Subscription.make('hotkey-shift-g', [scope], () =>
					appHotkeyStream('shift+g', allowedHotkeys(scope)).pipe(press(Msg.PressedScrollBottom())),
				),
			// Close hotkey.
			Subscription.make('hotkey-escape', [scope], () =>
				appHotkeyStream('Escape', {
					...allowedHotkeys(scope),
					// React's callback also stopped the other document listeners: this runs once the key is accepted.
					preventDefault: (event) => {
						event.stopImmediatePropagation()
						return true
					},
				}).pipe(press(Msg.PressedEscape())),
			),
			// Search hotkeys: open or toggle the bar; next and previous only while it is open.
			Subscription.make('hotkey-find', [scope], () =>
				appHotkeyStream(FIND_HOTKEY, findHotkeyOptions(scope)).pipe(press(Msg.ClickedSearchToggle())),
			),
			model.searchOpen &&
				Subscription.make('hotkey-find-next', [scope], () =>
					appHotkeyStream(FIND_NEXT_HOTKEY, findHotkeyOptions(scope)).pipe(press(Msg.PressedFindNext())),
				),
			model.searchOpen &&
				Subscription.make('hotkey-find-previous', [scope], () =>
					appHotkeyStream(FIND_PREV_HOTKEY, findHotkeyOptions(scope)).pipe(press(Msg.PressedFindPrevious())),
				),
		]
	},
	view: (h, model) => {
		const props = h.props
		const { artifactId, content, filePath, fileName, size } = props
		const derived = deriveOf(props, model)
		const { view } = derived
		const searchTab = view === 'diff' ? 'rendered' : view
		const rendererKind = getArtifactRendererKind(fileName ?? '', searchTab)
		const hasActions = !!(artifactId || filePath)
		const entries = artifactActionsMenuEntries({
			artifactId,
			filePath,
			workingDirectory: model.workingDirectory,
			content,
		})
		const items = entries.flatMap((entry) =>
			Predicate.isTagged(entry, 'Item') ? [{ value: entry.value, label: entry.label }] : [],
		)

		return ArtifactSearch(h, {
			key: 'search',
			props: {
				open: model.searchOpen,
				content,
				activeTab: searchTab,
				rendererKind,
				editor: model.editor,
				// The viewer registered its handle only while the rendered JSON tree was drawn.
				structuredSearch:
					rendererKind === 'json-tree' && isStructuredArtifactFile(fileName ?? '')
						? createJsonArtifactSearchHandle({
								content,
								kind: isJsonlFile(fileName ?? '') ? 'jsonl' : 'json',
								onChange: () => undefined,
							})
						: null,
				contentContainer: model.container,
				step: model.searchStep,
			},
			onEmit: { Navigated: () => Msg.NavigatedSearch(), RequestedClose: () => Msg.ClosedSearch() },
			view: (search) =>
				DropdownMenu(h, {
					key: 'share',
					props: { items, align: 'start' },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => Msg.PickedAction({ value }),
					},
					view: (menu) =>
						h.div
							.attrs({ tabindex: '-1' })
							.class(
								cn(
									'fixed inset-y-0 right-0 z-40 flex flex-col bg-background border-l border-border shadow-xl transition-[width] duration-300 ease-in-out',
									WIDTH_CLASSES.get(size),
									props.class,
								),
							)
							.onMount(
								CaptureContainer().pipe(Mount.map((container) => Msg.CapturedContainer({ container }))),
							)
							.children(
								// Scrollable content
								h.div.class('flex-1 overflow-auto').children(
									ArtifactViewerSurface(h, {
										props: {
											artifactId,
											taskId: props.taskId,
											resourceOwnerUserId: props.resourceOwnerUserId,
											organizationId: model.userInfo.dbOrganizationId,
											currentUserId: model.userInfo.userId,
											displayMode: 'sidebar',
											content,
											fileName,
											imageUrl: model.downloadUrl,
											storageType: props.storageType,
											tabValue: view,
											stickyHeader: true,
											noBorder: true,
											canExpand: size !== 'full',
											canCollapse: size !== 'hidden',
											canClose: props.canClose === true,
											searchEnabled: true,
											canToggleSearch: true,
											searchQuery: search.query,
											searchCurrentMatch: search.searchCurrentMatch,
											structuredSearch:
												rendererKind === 'json-tree'
													? { query: search.query, activeIndex: search.currentIndex }
													: undefined,
											hasSearchBar: search.isOpen,
											// Mouse events are ignored for a moment after each keyboard navigation.
											shouldIgnoreMouseEvent: () => model.navigation.navigating,
											versionDiff: model.versionDiff ?? undefined,
										},
										onEmit: viewerMessageOf,
										slots: {
											actionsMenu: hasActions
												? DropdownMenuTrigger(
														menu,
														Button(h, {
															variant: 'ghost',
															size: 'icon',
															class: 'h-6 w-6',
														}).attr('aria-label', 'Share artifact'),
													).children(
														Icon(h, 'Share', Share, {
															class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
														}),
													)
												: undefined,
											search: search.isOpen
												? ArtifactSearchBar(h, {
														query: search.query,
														totalMatches: search.totalMatches,
														currentIndex: search.currentIndex,
														parts: search,
													})
												: undefined,
										},
									}),
								),
								hasActions
									? DropdownMenuContent(h, menu, {
											children: ArtifactActionsMenuItems(entries, {
												item: (entry, key) =>
													DropdownMenuItem(h, menu, {
														value: entry.value,
														variant: entry.destructive ? 'destructive' : undefined,
														children: [entry.label],
													}).key(key),
												separator: (key) => DropdownMenuSeparator(h, menu).key(key),
											}),
										})
									: undefined,
							),
				}),
		})
	},
})

// The panel's own component. Draw it only while visible: a hidden panel is no element and keeps no state (React's outer
// `ArtifactViewerPanel` returned null, and its inner component remounted when `artifactId` changed).
export const ArtifactViewerPanelContent = ArtifactViewerPanelMembers

export const ArtifactViewerPanel = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly props: Props
		readonly onEmit: (event: typeof ArtifactViewerPanelEvents.Type) => NoInfer<Msg> | undefined
	},
) =>
	input.props.size === 'hidden'
		? h.text('')
		: ArtifactViewerPanelContent(h, {
				key: input.props.artifactId ?? '',
				props: input.props,
				onEmit: input.onEmit,
			})
