import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import {
	type ArtifactCommentPersistence,
	type ArtifactCommentProjectionRow,
	type ArtifactDeliveryCapability,
	type ArtifactOutlinePreference,
	type ArtifactPresentationHandle,
	type ArtifactReviewIdentity,
	type ArtifactScrollSnapshot,
	type CommentProjectionIdentity,
	type CommentThreadBucket,
	type Editor,
	type ProjectedCommentThread,
	useActiveOutlineStore,
} from '@humanlayer/ui/artifact-viewer-v2'
import { ArtifactSelectionToolbar } from '@humanlayer/ui/artifact-viewer-v2/comments/ArtifactSelectionToolbar.ui'
import {
	ArtifactController,
	type ArtifactControllerPortsUi,
	ArtifactControllerMessage,
	type ArtifactControllerRequest,
	ArtifactControllerSend,
	type ArtifactHotkeyStream,
} from '@humanlayer/ui/artifact-viewer-v2/controller/useArtifactController.ui'
import { ArtifactVersionDiff } from '@humanlayer/ui/artifact-viewer-v2/diff/ArtifactVersionDiff.ui'
import { ArtifactDocument } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactDocument.ui'
import { ArtifactViewerV2 as ArtifactViewerV2Shell } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactViewerV2.ui'
import { ArtifactViewerWorkspace } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactViewerWorkspace.ui'
import { ArtifactOutline } from '@humanlayer/ui/artifact-viewer-v2/toc/ArtifactOutline.ui'
import { MarkdownViewerV2 } from '@humanlayer/ui/artifact-viewer-v2/viewer/MarkdownViewerV2.ui'
import { RawArtifactView } from '@humanlayer/ui/artifact-viewer-v2/viewer/RawArtifactView.ui'
import { ArtifactSearchBar } from '@humanlayer/ui/components/artifact-search-bar.ui'
import { getArtifactViewerViewOptions, type ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewerTabs, ContentCopyButton } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from '@humanlayer/ui/components/context-menu.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { ArtifactSearchCurrentMatch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import { Effect, Equal, Exit, Fiber, Queue, Schema, Scope, Stream } from 'effect'
import { Link, MessageSquareText, Search, TableOfContents } from 'lucide'
import { toast } from 'sonner'

import { artifactCommentDeliveryTraySlotId } from '@/components/comment-delivery/tray-slot'
import { deliveryModeStream, setDeliveryMode } from '@/components/comment-delivery/useDeliveryPreference.ui'
import { leaveRightPaneForMain } from '@/components/keyboard-focus-transfer'
import { riptideLanguageRenderersUi } from '@/components/markdown-viewer/MarkdownViewerWithTaskArtifact.ui'
import { appHotkeyStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { pathParamStream, searchParamStream } from '@/effect-ui/router.ui'
import { editableFocusStream, editableHasDomFocus } from '@/hooks/hotkeys/editable-focus.ui'
import { recordHotkeyDebugEvent } from '@/hooks/hotkeys/focus-debug'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useCommandPaletteStore } from '@/hooks/stores/commandPaletteStore'
import { useDiagnosticStore } from '@/hooks/stores/diagnosticStore'
import { type FocusedArea, useFocusStore } from '@/hooks/stores/focusStore'
import { commandPaletteSelectionStream } from '@/hooks/useCommandPaletteAction.ui'
import { SEND_ALL_COMMENTS_AND_RESOLVE_ID, SEND_ALL_COMMENTS_ID } from '@/hooks/useSessionCommandPaletteActions.ui'
import { buildArtifactHeadingLink } from '@/lib/artifact-heading-link'
import {
	artifactSidePanelTrace,
	bindArtifactTraceNode,
	releaseArtifactTraceInstance,
	sampleArtifactTraceStyles,
} from '@/lib/artifact-side-panel-trace'

import { ArtifactVersionSelectors } from './ArtifactVersionSelectors.ui'
import { ArtifactCommentComposer } from './comments/ArtifactCommentComposer.ui'
import { ArtifactCommentDocumentLayer } from './comments/ArtifactCommentDocumentLayer.ui'
import { ArtifactCommentRail } from './comments/ArtifactCommentRail.ui'
import { ArtifactTargetHotkeyBoundary } from './comments/ArtifactTargetHotkeyBoundary.ui'
import { ArtifactBulkDelivery } from './delivery/ArtifactBulkDelivery.ui'
import {
	type ArtifactFeedbackDeliveryOutcome,
	type ArtifactFeedbackDeliveryProgress,
	idleArtifactFeedbackDelivery,
	settleArtifactFeedbackDelivery,
} from './delivery/useArtifactFeedbackDelivery.ui'
import {
	canResolveAllComments,
	canResolveSentComments,
	type CommentSendInput,
	commentSendHotkeyEnabled,
	commentSendHotkeyStream,
	commentSendPaletteActions,
	copyComments,
	executeCommentSend,
	resolveAllArtifactComments,
	resolveSentComments,
} from './delivery/useCommentSendCommandPaletteActionsAndHotkeys.ui'
import { artifactReviewScopeActive, artifactViewerNavigationEnabled } from './keyboard-ownership'
import type { ArtifactVersionsState } from './useArtifactVersions.ui'
import {
	applyRailReveal,
	clearRailReveal,
	clearRailOpenRequest,
	CommentDeepLinkRouteApplier,
	copyCommentThreadLink,
	type CommentDeepLinkState,
	initialCommentDeepLinkState,
	requestRailOpen,
} from './useCommentDeepLink.ui'

export const EMPTY_FOLDED_HEADING_IDS: ReadonlySet<string> = new Set()

export type ResolveArtifactCommentBatch = (input: { artifactId: string; rootCommentIds: string[] }) => Promise<unknown>

/** Agent feedback delivery for a task-owned review. */
export interface ArtifactReviewDelivery {
	capability: ArtifactDeliveryCapability
	resolveBatch: ResolveArtifactCommentBatch
}

/**
 * Everything the viewer needs to show and write comments. The signed-in app
 * builds it from Electric sync (`useSyncedArtifactReview`); a share link builds
 * it from the share-link collections (`useShareLinkArtifactReview`).
 */
export interface ArtifactReview {
	/** Artifact-scoped rows, unprojected. May include optimistic rows. */
	rows: ArtifactCommentProjectionRow[]
	authors: ReadonlyMap<string, CommentProjectionIdentity>
	commentsReady: boolean
	/** Null: read-only. No composer, selection toolbar, reply, edit or delete. */
	persistence: ArtifactCommentPersistence | null
	identity: Omit<ArtifactReviewIdentity, 'artifactId'>
	/** The viewer's own name when `authors` does not know it (share-link guests). */
	currentUserDisplayName?: string
	canModeratePublicComments: boolean
	onInspectGuestIdentity?: (commentId: string) => void
	/**
	 * Null: no send-to-agent, bulk delivery, tray, per-thread delivery, or
	 * resolve controls. Resolved threads then accept replies directly.
	 */
	delivery: ArtifactReviewDelivery | null
}

export const EMPTY_ROWS: ArtifactCommentProjectionRow[] = []
export const EMPTY_AUTHORS: ReadonlyMap<string, CommentProjectionIdentity> = new Map()
export const READ_ONLY_PERSISTENCE: ArtifactCommentPersistence = {
	createComment: () => {},
	deleteComment: () => {},
	createReply: () => {},
	resolveComment: () => {},
}

// The port of `ArtifactViewerV2`, the Riptide UI wired leaf for Artifact Viewer V2 (the signed-in app and public share links).
//
//   ArtifactViewerV2(h, {
//     props: { artifactId, review, content, fileName, displayMode, viewMode, searchQuery?, searchCurrentMatch?, searchEnabled?,
//              showSearchButton?, hideHeader?, hasSearchBar?, versionDiff?, showDiffTab? },
//     onEmit: { RequestedViewMode: ({ mode }) => msg, RequestedSearchToggle, CreatedEditor: ({ editor }) => msg,
//               RegisteredPresentationHandle: ({ handle }) => msg, PickedVersionSource: ({ id }) => msg,
//               PickedVersionDestination: ({ id }) => msg, RequestedVersionRetry },
//     slots: { actionsMenu?, search? },
//   })
//
// What React took as callbacks, refs and children:
//   - `onViewModeChange` is `RequestedViewMode`, `onSearchToggleRequest` is `RequestedSearchToggle` (pass `showSearchButton: searchEnabled && onSearchToggleRequest`).
//   - `externalEditorRef` is `CreatedEditor`, sent each time the viewer has a new editor (React cleared the ref when the viewer went away, which no event can say).
//   - `presentationHandleRef` is `RegisteredPresentationHandle`: the handle's three methods, for the host that prepares a presentation change. The
//     host keeps it until it stops drawing the viewer. `completePresentationChange` here does not bump the controller's `layoutRevision`.
//   - `children` is the `search` slot (draw it with `hasSearchBar: true`, as React's `children` were truthy) and `actionsMenu` is the `actionsMenu` slot.
//   - `versionDiff` is the state `artifactVersionsStream` reports (no callbacks): its pickers and retry button are the three events above.
//     The version diff reads the diff style from a `DiffStyleProvider` above (`unified` without one).
//   - The viewer is keyed by `artifactId`, so a different artifact starts every piece of its state over, as React's `key` did.
// The delivery tray portal of the sidebar view is a second @effect/ui root mounted into the composer's tray slot element.
// Deviations: the comment rail's scroll holder is the body wrapper (the rail's `<aside>` is inside its component), the palette actions carry no icon
// (the palette still draws a React component), the controller's escape for a resolved heading link retries when the outline changes.

type DisplayMode = 'sidebar' | 'fullscreen'
const DisplayModeSchema = Schema.Literals(['sidebar', 'fullscreen'])
const OutlinePreferenceSchema = Schema.Literals(['auto', 'open', 'closed'])
const DeliveryModeSchema = Schema.Literals(['send', 'send-and-resolve'])

type ControllerParts = Component.Headless.Parts<typeof ArtifactController>
type ControllerRequestMessage = ArtifactControllerRequest
type H = Html.H<Message>

const COPY_HEADING_LINK_VALUE = 'copy-heading-link'

export const ArtifactViewerV2Props = Schema.Struct({
	artifactId: Schema.String,
	/** Null: view only. The document renders without a comment rail or composer. */
	review: Schema.NullOr(opaque<ArtifactReview>()),
	content: Schema.String,
	fileName: Schema.String,
	displayMode: DisplayModeSchema,
	viewMode: opaque<ArtifactViewMode>(),
	searchQuery: Schema.optional(Schema.String),
	searchCurrentMatch: Schema.optional(opaque<ArtifactSearchCurrentMatch | null>()),
	/** React's `searchEnabled` (default true). */
	searchEnabled: Schema.optional(Schema.Boolean),
	/** React's `onSearchToggleRequest` was given: with `searchEnabled`, the header has the search button. */
	showSearchButton: Schema.optional(Schema.Boolean),
	hideHeader: Schema.optional(Schema.Boolean),
	/** React's `children` were truthy: pass the `search` slot only when this is true. */
	hasSearchBar: Schema.optional(Schema.Boolean),
	versionDiff: Schema.optional(opaque<ArtifactVersionsState>()),
	/** Show the version diff tab (disabled until `versionDiff` arrives). Default true. */
	showDiffTab: Schema.optional(Schema.Boolean),
})
type Props = typeof ArtifactViewerV2Props.Type

export const ArtifactViewerV2Events = UiSchema.TaggedEnum({
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggle: {},
	CreatedEditor: { editor: opaque<Editor>() },
	RegisteredPresentationHandle: { handle: opaque<ArtifactPresentationHandle>() },
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	RequestedVersionRetry: {},
})
type ViewerEvent = typeof ArtifactViewerV2Events.Type

interface QueuedRequest {
	readonly id: number
	readonly request: ControllerRequestMessage
}

interface LayoutReady {
	readonly key: string
	readonly ready: boolean
}

const ArtifactViewerV2Message = UiSchema.TaggedEnum({
	// Facts the stores and the router report: what the hooks of the composition read.
	ChangedReadingFocus: { snapshot: Schema.NullOr(opaque<ArtifactScrollSnapshot>()) },
	ChangedFolds: { foldedHeadingIds: opaque<ReadonlySet<string>>() },
	ChangedSidebarOutlinePreference: { preference: OutlinePreferenceSchema },
	ChangedFullscreen: { isFullscreen: Schema.Boolean },
	ChangedTraceEnabled: { enabled: Schema.Boolean },
	ChangedCommandPaletteOpen: { open: Schema.Boolean },
	ChangedFocusedArea: { area: opaque<FocusedArea>() },
	ChangedLastNavWasHotkey: { value: Schema.Boolean },
	ChangedEditableFocus: { focused: Schema.Boolean },
	ChangedActiveOutline: { headingId: Schema.NullOr(Schema.String) },
	ChangedSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedRouteHeadingId: { headingId: Schema.NullOr(Schema.String) },
	ChangedRouteFullscreen: { fullscreen: Schema.Boolean },
	ChangedDeliveryMode: { mode: DeliveryModeSchema },
	// What the closure of the controller reports about itself.
	ChangedThreads: { threads: opaque<ProjectedCommentThread[]>() },
	CreatedViewerEditor: { editor: opaque<Editor>() },
	RegisteredViewerHandle: { handle: opaque<ArtifactPresentationHandle>() },
	// Requests for the controller: a descendant of its owner sends them (`ArtifactControllerSend`).
	QueuedControllerRequest: { request: opaque<ControllerRequestMessage>() },
	SentControllerRequest: { id: Schema.Number },
	SettledLayout: { key: Schema.String },
	ResolvedHeadingNavigation: { headingId: Schema.String, found: Schema.Boolean },
	// The comment deep link.
	RequestedViewModeForDeepLink: { mode: opaque<ArtifactViewMode>() },
	RevealedRail: {
		rootId: Schema.String,
		replyId: Schema.NullOr(Schema.String),
		visibility: opaque<CommentThreadBucket>(),
	},
	RequestedRailOpen: {},
	AppliedRailOpenRequest: {},
	ClearedRailReveal: {},
	RequestedCopyThreadLink: { rootId: Schema.String },
	RequestedInspectGuestIdentity: { commentId: Schema.String },
	// The header and the body.
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	ClickedSearchButton: {},
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	ClickedRetryVersions: {},
	// The heading context menu.
	ReportedContextTarget: { headingId: Schema.NullOr(Schema.String) },
	RequestedOpenHeadingMenu: {},
	RequestedCloseHeadingMenu: {},
	PickedCopyHeadingLink: {},
	// Bulk delivery of the comments.
	RequestedDeliver: { mode: DeliveryModeSchema },
	RequestedCopyComments: {},
	PickedDeliveryMode: { mode: DeliveryModeSchema },
	RequestedResolveSentComments: {},
	RequestedResolveAllComments: {},
	PressedSendCommentsHotkey: {},
	CompletedDeliveryStep: { outcome: opaque<ArtifactFeedbackDeliveryOutcome>() },
	CompletedResolveAllComments: {},
})
type Message = typeof ArtifactViewerV2Message.Type
const Msg = ArtifactViewerV2Message
const Request = ArtifactControllerMessage

const ArtifactViewerV2Model = Schema.Struct({
	traceInstanceId: Schema.String,
	readingFocus: Schema.NullOr(opaque<ArtifactScrollSnapshot>()),
	foldedHeadingIds: opaque<ReadonlySet<string>>(),
	sidebarOutlinePreference: OutlinePreferenceSchema,
	isFullscreen: Schema.Boolean,
	traceEnabled: Schema.Boolean,
	commandPaletteOpen: Schema.Boolean,
	focusedArea: opaque<FocusedArea>(),
	lastNavWasHotkey: Schema.Boolean,
	editableFocused: Schema.Boolean,
	activeOutlineId: Schema.NullOr(Schema.String),
	sessionId: Schema.NullOr(Schema.String),
	routeHeadingId: Schema.NullOr(Schema.String),
	routeFullscreen: Schema.Boolean,
	layoutReady: opaque<LayoutReady>(),
	commentDeepLink: opaque<CommentDeepLinkState>(),
	appliedHeadingId: Schema.NullOr(Schema.String),
	contextHeadingId: Schema.NullOr(Schema.String),
	headingMenuOpen: Schema.Boolean,
	requests: opaque<ReadonlyArray<QueuedRequest>>(),
	nextRequestId: Schema.Number,
	threads: opaque<ProjectedCommentThread[]>(),
	deliveryMode: DeliveryModeSchema,
	deliveryProgress: opaque<ArtifactFeedbackDeliveryProgress>(),
	resolvingAll: Schema.Boolean,
})
type Model = typeof ArtifactViewerV2Model.Type

const NO_THREADS: ProjectedCommentThread[] = []

// ---------------------------------------------------------------------------------------------------------------------
// What the hooks of the composition derived
// ---------------------------------------------------------------------------------------------------------------------

const scopesOf = (displayMode: DisplayMode) => ({
	scope: displayMode === 'fullscreen' ? HOTKEY_SCOPES.ARTIFACT_FULLSCREEN : HOTKEY_SCOPES.ARTIFACT_PANEL,
	reviewScope:
		displayMode === 'fullscreen'
			? HOTKEY_SCOPES.ARTIFACT_V2_FULLSCREEN_REVIEW
			: HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
})

// `useArtifactNavigationContext`.
const navigationOf = (props: Props, model: Model) => {
	const { scope, reviewScope } = scopesOf(props.displayMode)
	const navigationEnabled = artifactViewerNavigationEnabled({
		displayMode: props.displayMode,
		isFullscreen: model.isFullscreen,
		focusedArea: model.focusedArea,
		enabled: !model.commandPaletteOpen,
		editableFocused: model.editableFocused,
	})
	return { scope, reviewScope, navigationEnabled }
}

const setLastNavWasHotkey = (displayMode: DisplayMode) => (value: boolean) => {
	if (value) {
		recordHotkeyDebugEvent({
			key: 'artifact h/j/k/l',
			outcome: 'fired',
			reason: `${displayMode} navigation enabled`,
		})
	}
	useFocusStore.getState().setLastNavWasHotkey(value)
}

// The ports of the controller, built as `ArtifactViewerV2` and `ArtifactViewerV2Composition` built them.
const portsOf = (props: Props, model: Model): ArtifactControllerPortsUi => {
	const { review, artifactId, displayMode } = props
	const { scope, reviewScope, navigationEnabled } = navigationOf(props, model)
	const controllerEnabled = navigationEnabled && props.viewMode === 'rendered'
	return {
		presentation: displayMode,
		document: { content: props.content, customLanguageRenderers: riptideLanguageRenderersUi },
		persistence: review?.persistence ?? READ_ONLY_PERSISTENCE,
		comments: { rows: review?.rows ?? EMPTY_ROWS, authors: review?.authors ?? EMPTY_AUTHORS },
		keyboard: {
			documentScopes: [scope, reviewScope],
			// ⇧O/⇧C also fire from the host page scopes (mirroring the artifact switcher's ⇧A); j/k stay panel-scoped.
			toggleScopes:
				scope === HOTKEY_SCOPES.ARTIFACT_PANEL
					? [scope, reviewScope, HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.SESSION_DETAIL]
					: [scope, reviewScope],
			reviewScope,
			enabled: controllerEnabled,
			navigationEnabled: controllerEnabled,
			searchEnabled: false,
		},
		focus: { lastNavWasHotkey: model.lastNavWasHotkey, setLastNavWasHotkey: setLastNavWasHotkey(displayMode) },
		identity: { artifactId, userId: undefined, ...review?.identity },
		scrollRestoration: {
			snapshot: model.readingFocus,
			publishSnapshot: (snapshot) => useArtifactViewerStore.getState().publishReadingFocus(snapshot),
			ownsReadingFocus: displayMode === 'fullscreen' ? model.isFullscreen : !model.isFullscreen,
			writer: displayMode,
		},
		folds: {
			foldedHeadingIds: model.foldedHeadingIds,
			setFoldedHeadingIds: (next) => useArtifactViewerStore.getState().setArtifactFolds(artifactId, next),
		},
		outlinePreference:
			displayMode === 'sidebar'
				? {
						preference: model.sidebarOutlinePreference,
						setPreference: (preference: ArtifactOutlinePreference) =>
							useArtifactViewerStore.getState().setSidebarOutlinePreference(preference),
					}
				: undefined,
		// The split-view pane is too narrow to spend on the rail up front; the fullscreen overlay keeps the rail open by default.
		commentRailDefaultOpen: displayMode === 'fullscreen',
		trace: artifactSidePanelTrace,
		traceInstanceId: model.traceInstanceId,
	}
}

const hotkeyScopesOf = (displayMode: DisplayMode): HotkeyScope[] => {
	const { scope, reviewScope } = scopesOf(displayMode)
	return displayMode === 'fullscreen' ? [scope, reviewScope] : [HOTKEY_SCOPES.SESSION_DETAIL, scope, reviewScope]
}

const withRequests = (model: Model, requests: ReadonlyArray<ControllerRequestMessage>) => ({
	requests: [...model.requests, ...requests.map((request, index) => ({ id: model.nextRequestId + index, request }))],
	nextRequestId: model.nextRequestId + requests.length,
})

const queue = (request: ControllerRequestMessage): Message => Msg.QueuedControllerRequest({ request })

// What the comment send input is made of while the review delivers.
const sendInputOf = (props: Props, model: Model): CommentSendInput<unknown> | null => {
	const delivery = props.review?.delivery
	if (!delivery) {
		return null
	}
	return {
		artifactId: props.artifactId,
		fileName: props.fileName,
		threads: model.threads,
		capability: delivery.capability,
		resolveBatch: (input) => Effect.tryPromise(() => delivery.resolveBatch(input)),
	}
}

const capabilityOf = (props: Props): ArtifactDeliveryCapability | null => props.review?.delivery?.capability ?? null

// `ArtifactBulkDeliveryModel` as the fields the control takes.
const BulkDelivery = (
	h: H,
	input: {
		readonly key: string
		readonly capability: ArtifactDeliveryCapability
		readonly model: Model
		readonly primaryLabel?: string | undefined
	},
) =>
	ArtifactBulkDelivery<Message>(h, {
		key: input.key,
		capability: input.capability,
		mode: input.model.deliveryMode,
		count: input.model.threads.length,
		pending: input.model.deliveryProgress.pending,
		error: input.model.deliveryProgress.error,
		onCopy: () => Msg.RequestedCopyComments(),
		onDeliver: (mode) => Msg.RequestedDeliver({ mode }),
		onModeChange: (mode) => Msg.PickedDeliveryMode({ mode }),
		onResolveSentComments: canResolveSentComments(input.model.deliveryProgress)
			? () => Msg.RequestedResolveSentComments()
			: null,
		primaryLabel: input.primaryLabel,
	})

// ---------------------------------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------------------------------

const LeaveRightPaneForMain = Command.make('app/artifactViewerV2/LeaveRightPaneForMain', {}, () =>
	Effect.sync(() => {
		leaveRightPaneForMain()
		return Component.noop
	}),
)

const CopyHeadingLink = Command.make(
	'app/artifactViewerV2/CopyHeadingLink',
	{ args: { artifactId: Schema.String, headingId: Schema.String, displayMode: DisplayModeSchema } },
	({ artifactId, headingId, displayMode }) =>
		Effect.tryPromise(() =>
			navigator.clipboard.writeText(
				buildArtifactHeadingLink(window.location.href, artifactId, headingId, displayMode),
			),
		).pipe(
			Effect.match({
				onSuccess: () => {
					toast.success('Link to header copied to clipboard')
					return Component.noop
				},
				onFailure: () => {
					toast.error('Failed to copy link to header')
					return Component.noop
				},
			}),
		),
)

const CopyThreadLink = Command.make(
	'app/artifactViewerV2/CopyThreadLink',
	{ args: { artifactId: Schema.String, displayMode: DisplayModeSchema, rootId: Schema.String } },
	({ artifactId, displayMode, rootId }) =>
		copyCommentThreadLink({ artifactId, displayMode, rootId }).pipe(Effect.as(Component.noop)),
)

const InspectGuestIdentity = Command.make(
	'app/artifactViewerV2/InspectGuestIdentity',
	{ args: { review: opaque<ArtifactReview>(), commentId: Schema.String } },
	({ review, commentId }) =>
		Effect.sync(() => {
			review.onInspectGuestIdentity?.(commentId)
			return Component.noop
		}),
)

const RunDeliveryStep = Command.make(
	'app/artifactViewerV2/RunDeliveryStep',
	{ args: { run: opaque<Effect.Effect<ArtifactFeedbackDeliveryOutcome>>() } },
	({ run }) => run.pipe(Effect.map((outcome) => Msg.CompletedDeliveryStep({ outcome }))),
)

const ResolveAllComments = Command.make(
	'app/artifactViewerV2/ResolveAllComments',
	{ args: { input: opaque<CommentSendInput<unknown>>() } },
	({ input }) => resolveAllArtifactComments(input).pipe(Effect.as(Msg.CompletedResolveAllComments())),
)

const SetDeliveryMode = Command.make(
	'app/artifactViewerV2/SetDeliveryMode',
	{ args: { mode: DeliveryModeSchema } },
	({ mode }) =>
		Effect.sync(() => {
			setDeliveryMode(mode)
			return Component.noop
		}),
)

// ---------------------------------------------------------------------------------------------------------------------
// Mounts
// ---------------------------------------------------------------------------------------------------------------------

// What the closure of the controller reports to the composition: React's `externalEditorRef`, `presentationHandleRef` and the
// threads the delivery reads. A hidden span holds it. Each value is reported when it changes.
const ViewerReport = Schema.Union([
	Schema.Struct({ type: Schema.Literal('editor'), editor: opaque<Editor>() }),
	Schema.Struct({ type: Schema.Literal('threads'), threads: opaque<ProjectedCommentThread[]>() }),
	Schema.Struct({ type: Schema.Literal('handle'), handle: opaque<ArtifactPresentationHandle>() }),
])
type ViewerReport = typeof ViewerReport.Type

const ReportViewer = Mount.makeStream(
	'ReportArtifactViewer',
	{
		args: {
			editor: opaque<Editor | null>(),
			threads: opaque<ProjectedCommentThread[]>(),
			handle: opaque<ArtifactPresentationHandle>(),
		},
	},
	(_node: HTMLElement, args, changes) =>
		Stream.callback<ViewerReport>(
			Effect.fnUntraced(function* (queue) {
				let previous: { editor: Editor | null; threads: unknown; handle: unknown } = {
					editor: null,
					threads: undefined,
					handle: undefined,
				}
				const report = (next: typeof args) => {
					if (next.editor !== null && next.editor !== previous.editor) {
						Queue.offerUnsafe(queue, { type: 'editor', editor: next.editor })
					}
					if (next.threads !== previous.threads) {
						Queue.offerUnsafe(queue, { type: 'threads', threads: next.threads })
					}
					if (next.handle !== previous.handle) {
						Queue.offerUnsafe(queue, { type: 'handle', handle: next.handle })
					}
					previous = { editor: next.editor, threads: next.threads, handle: next.handle }
				}
				report(args)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => report(next))).pipe(Effect.forkScoped)
			}),
		),
)

// The context menu of the document: a right click on a heading names it, anywhere else it shows no menu.
const TrackHeadingContext = Mount.makeStream('TrackArtifactHeadingContext', {}, (node: HTMLElement) =>
	Stream.callback<{ readonly headingId: string | null }>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					const onContextMenu = (event: MouseEvent) => {
						const target = event.target instanceof Element ? event.target : null
						const heading = target?.closest('[data-heading-id]')
						const headingId = heading instanceof HTMLElement ? heading.dataset.headingId : undefined
						if (!headingId) {
							event.preventDefault()
							Queue.offerUnsafe(queue, { headingId: null })
							return
						}
						Queue.offerUnsafe(queue, { headingId })
					}
					node.addEventListener('contextmenu', onContextMenu)
					return onContextMenu
				}),
				(onContextMenu) => Effect.sync(() => node.removeEventListener('contextmenu', onContextMenu)),
			)
		}),
	),
)

// `bindViewer`'s trace half: the viewer element, for the side panel trace.
const BindViewerTrace = Mount.makeStream(
	'BindArtifactViewerTrace',
	{ args: { instanceId: Schema.String } },
	(node: HTMLElement, { instanceId }) =>
		Stream.callback<never>(
			Effect.fnUntraced(function* () {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						bindArtifactTraceNode(instanceId, 'viewer', node.closest<HTMLElement>('.artifact-viewer-v2'))
					}),
					() =>
						Effect.sync(() => {
							bindArtifactTraceNode(instanceId, 'viewer', null)
						}),
				)
			}),
		),
)

// `ArtifactSidePanelTraceBinding`: draw it keyed by the snapshot key, so it records again whenever that changes.
const RecordPanelGates = Mount.makeStream(
	'RecordArtifactPanelGates',
	{
		args: {
			instanceId: Schema.String,
			displayMode: DisplayModeSchema,
			outlineOpen: Schema.Boolean,
			commentRailOpen: Schema.Boolean,
			openThreadCount: Schema.Number,
			resolvedThreadCount: Schema.Number,
			hasThreads: Schema.Boolean,
			defaultActiveHeadingId: Schema.NullOr(Schema.String),
			outlineCount: Schema.Number,
			blockCount: Schema.Number,
		},
	},
	(node: HTMLElement, args) =>
		Stream.callback<never>(
			Effect.fnUntraced(function* () {
				const { instanceId } = args
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const viewer = node.closest<HTMLElement>('.artifact-viewer-v2')
						bindArtifactTraceNode(instanceId, 'viewer', viewer)
						artifactSidePanelTrace.record('panel-gates', {
							instanceId,
							displayMode: args.displayMode,
							outlineOpen: args.outlineOpen,
							commentRailOpen: args.commentRailOpen,
							openThreadCount: args.openThreadCount,
							resolvedThreadCount: args.resolvedThreadCount,
							outlineSlotPresent: args.outlineOpen,
							railSlotPresent: args.hasThreads && args.commentRailOpen,
							activeHeadingId:
								useActiveOutlineStore.getState().activeHeadingId ?? args.defaultActiveHeadingId,
							outlineCount: args.outlineCount,
							foldCount: args.outlineCount - args.blockCount,
						})
						sampleArtifactTraceStyles(instanceId, 'controller-state')
						return requestAnimationFrame(() => {
							bindArtifactTraceNode(
								instanceId,
								'outline',
								viewer?.querySelector<HTMLElement>('.artifact-viewer-v2-outline') ?? null,
							)
							bindArtifactTraceNode(
								instanceId,
								'rail',
								viewer?.querySelector<HTMLElement>('.artifact-viewer-v2-review-rail') ?? null,
							)
							bindArtifactTraceNode(
								instanceId,
								'workspace',
								viewer?.querySelector<HTMLElement>('.artifact-viewer-v2-workspace') ?? null,
							)
						})
					}),
					(frame) => Effect.sync(() => cancelAnimationFrame(frame)),
				)
			}),
		),
)

// ---------------------------------------------------------------------------------------------------------------------
// The delivery tray: a second @effect/ui root in the composer's slot element (React's `createPortal`)
// ---------------------------------------------------------------------------------------------------------------------

const TrayProps = Schema.Struct({
	capability: opaque<ArtifactDeliveryCapability>(),
	mode: DeliveryModeSchema,
	count: Schema.Number,
	pending: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
	canResolveSentComments: Schema.Boolean,
})
type TrayProps = typeof TrayProps.Type

const ArtifactDeliveryTrayMessage = UiSchema.TaggedEnum({
	ClickedCopyAll: {},
	ClickedDeliverAll: { mode: DeliveryModeSchema },
	PickedMode: { mode: DeliveryModeSchema },
	ClickedResolveSentComments: {},
})

type ArtifactDeliveryTrayMessage = typeof ArtifactDeliveryTrayMessage.Type

const ArtifactDeliveryTrayEvents = UiSchema.TaggedEnum({
	RequestedCopyAll: {},
	RequestedDeliverAll: { mode: DeliveryModeSchema },
	RequestedMode: { mode: DeliveryModeSchema },
	RequestedResolveSentComments: {},
})
type ArtifactDeliveryTrayEvent = typeof ArtifactDeliveryTrayEvents.Type

// What `SidebarArtifactDeliveryTray` drew: the bulk delivery control, labelled "Send Comments".
const ArtifactDeliveryTray = Html.component({
	name: 'ArtifactDeliveryTray',
	props: TrayProps,
	model: Schema.Struct({}),
	message: ArtifactDeliveryTrayMessage,
	events: ArtifactDeliveryTrayEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedCopyAll: ($) => $.emit(ArtifactDeliveryTrayEvents.RequestedCopyAll()),
		ClickedDeliverAll: ($, { mode }) => $.emit(ArtifactDeliveryTrayEvents.RequestedDeliverAll({ mode })),
		PickedMode: ($, { mode }) => $.emit(ArtifactDeliveryTrayEvents.RequestedMode({ mode })),
		ClickedResolveSentComments: ($) => $.emit(ArtifactDeliveryTrayEvents.RequestedResolveSentComments()),
	},
	view: (h) => {
		const props = h.props
		return ArtifactBulkDelivery<ArtifactDeliveryTrayMessage>(h, {
			capability: props.capability,
			mode: props.mode,
			count: props.count,
			pending: props.pending,
			error: props.error,
			onCopy: () => ArtifactDeliveryTrayMessage.ClickedCopyAll(),
			onDeliver: (mode) => ArtifactDeliveryTrayMessage.ClickedDeliverAll({ mode }),
			onModeChange: (mode) => ArtifactDeliveryTrayMessage.PickedMode({ mode }),
			onResolveSentComments: props.canResolveSentComments
				? () => ArtifactDeliveryTrayMessage.ClickedResolveSentComments()
				: null,
			primaryLabel: 'Send Comments',
		})
	},
})

const trayMessageOf = (event: ArtifactDeliveryTrayEvent): Message =>
	ArtifactDeliveryTrayEvents.match(event, {
		RequestedCopyAll: (): Message => Msg.RequestedCopyComments(),
		RequestedDeliverAll: ({ mode }): Message => Msg.RequestedDeliver({ mode }),
		RequestedMode: ({ mode }): Message => Msg.PickedDeliveryMode({ mode }),
		RequestedResolveSentComments: (): Message => Msg.RequestedResolveSentComments(),
	})

interface HostedTray {
	readonly target: HTMLElement
	readonly setProps: (props: TrayProps) => void
	readonly dispose: () => void
}

// The sidebar slot can arrive after the viewer, including after a direct fullscreen entry: watch the document for it.
const HostDeliveryTray = Mount.makeStream(
	'HostArtifactDeliveryTray',
	{ args: { sessionId: Schema.String, tray: opaque<TrayProps>() } },
	(_node: HTMLElement, args, changes) =>
		Stream.callback<ArtifactDeliveryTrayEvent>(
			Effect.fnUntraced(function* (queue) {
				const slotId = artifactCommentDeliveryTraySlotId(args.sessionId)
				let latest = args.tray
				let hosted: HostedTray | null = null
				const host = (target: HTMLElement): HostedTray => {
					const scope = Scope.makeUnsafe()
					let root: { readonly setProps: (props: TrayProps) => void } | undefined
					const mounting = Effect.runFork(
						BrowserHost.mountEffect(ArtifactDeliveryTray, latest, target, {
							head: false,
							key: `artifact-delivery-tray-${args.sessionId}`,
							onEmit: (event) => {
								Queue.offerUnsafe(queue, event)
							},
						}).pipe(
							Scope.provide(scope),
							Effect.tap((mounted) =>
								Effect.sync(() => {
									root = mounted
									mounted.setProps(latest)
								}),
							),
						),
					)
					return {
						target,
						setProps: (next) => root?.setProps(next),
						dispose: () => {
							root = undefined
							Effect.runFork(
								Fiber.interrupt(mounting).pipe(Effect.andThen(Scope.close(scope, Exit.void))),
							)
						},
					}
				}
				const syncTarget = () => {
					const target = document.getElementById(slotId)
					if (target === hosted?.target) {
						return
					}
					hosted?.dispose()
					hosted = target === null ? null : host(target)
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						syncTarget()
						const created = new MutationObserver(syncTarget)
						created.observe(document.body, { childList: true, subtree: true })
						return created
					}),
					(created) =>
						Effect.sync(() => {
							created.disconnect()
							hosted?.dispose()
							hosted = null
						}),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						latest = next.tray
						hosted?.setProps(latest)
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// ---------------------------------------------------------------------------------------------------------------------
// ArtifactHostEscape: `useArtifactHostEscape`
// ---------------------------------------------------------------------------------------------------------------------

const ArtifactHostEscapeMessage = UiSchema.TaggedEnum({ PressedEscape: {} })

// Escape leaves the right pane for the main pane. It draws nothing; draw it in the closure, where the controller's flags are known.
const ArtifactHostEscape = Html.component({
	name: 'ArtifactHostEscape',
	props: Schema.Struct({
		scope: Schema.String,
		reviewScope: Schema.String,
		enabled: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: ArtifactHostEscapeMessage,
}).make({
	init: () => ({}),
	update: {
		PressedEscape: ($) => $.run(LeaveRightPaneForMain.make({})),
	},
	subscriptions: ({ props }) => [
		props.enabled &&
			Subscription.make('host-escape', [props.scope, props.reviewScope], ([scope, reviewScope]) =>
				appHotkeyStream('escape', {
					scopes: [scope, reviewScope],
					area: 'RIGHT_PANE',
					preventDefault: (event) => {
						event.stopImmediatePropagation()
						return true
					},
				}).pipe(Stream.map(() => ArtifactHostEscapeMessage.PressedEscape())),
			),
	],
	view: (h) => h.text(''),
})

// ---------------------------------------------------------------------------------------------------------------------
// The version diff
// ---------------------------------------------------------------------------------------------------------------------

const DIFF_NOTICE_CLASS = 'flex min-h-48 items-center justify-center p-6 text-sm text-muted-foreground'

const VersionDiffView = (h: H, versionDiff: ArtifactVersionsState | undefined) => {
	if (versionDiff?.error) {
		return h.div
			.class('flex min-h-48 flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground')
			.children(
				h.p.children('Unable to load artifact versions.'),
				Button(h, { variant: 'outline', size: 'sm' }).on('click', Msg.ClickedRetryVersions()).children('Retry'),
			)
	}
	if (versionDiff?.isLoading) {
		return h.div.class(DIFF_NOTICE_CLASS).children('Loading versions...')
	}
	if (versionDiff?.sourceId === null) {
		return h.div.class(DIFF_NOTICE_CLASS).children('No earlier versions are available.')
	}
	if (versionDiff?.sourceLabel && versionDiff.sourceText !== null && versionDiff.destinationText !== null) {
		return ArtifactVersionDiff(h, {
			props: {
				sourceLabel: versionDiff.sourceLabel,
				sourceText: versionDiff.sourceText,
				destinationLabel: versionDiff.destinationLabel,
				destinationText: versionDiff.destinationText,
				showFileHeader: false,
			},
		})
	}
	return h.div.class(DIFF_NOTICE_CLASS).children('Version comparison is unavailable.')
}

// ---------------------------------------------------------------------------------------------------------------------
// The toggles drawn in the corners of the document
// ---------------------------------------------------------------------------------------------------------------------

// `OutlineToggleButton` and `CommentRailToggleButton`: the click is the controller's own request.
const ToggleButton = (
	h: H,
	controller: ControllerParts,
	input: {
		readonly key: string
		readonly cornerClass: string
		readonly buttonClass: string
		readonly label: string
		readonly open: boolean
		readonly request: ControllerRequestMessage
		readonly icon: 'outline' | 'rail'
		readonly tooltip: string
		readonly shortcut: string
	},
) =>
	h.div.class(input.cornerClass).children(
		Tooltip(h, {
			key: input.key,
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					controller.trigger(
						Button(h, { variant: 'ghost', size: 'icon', class: input.buttonClass })
							.attr('aria-label', input.label)
							.attr('aria-pressed', String(input.open)),
						input.request,
					),
				).children(
					input.icon === 'outline'
						? Icon(h, 'TableOfContents', TableOfContents, { class: 'h-3.5 w-3.5' })
						: Icon(h, 'MessageSquareText', MessageSquareText, { class: 'h-3.5 w-3.5' }),
					TooltipContent(h, tooltip, {
						children: [
							h.p
								.class('flex items-center gap-1')
								.children(`${input.tooltip} `, KeyboardShortcut(h).children(input.shortcut)),
						],
					}),
				),
		}),
	)

// ---------------------------------------------------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------------------------------------------------

const searchSlotOf = (h: H, hasSearchBar: boolean | undefined, search: View.Outlet) =>
	hasSearchBar ? h.div.class('artifact-viewer-v2-search').children(search) : null

const ArtifactViewerV2Composition = Html.component({
	name: 'ArtifactViewerV2Composition',
	props: ArtifactViewerV2Props,
	model: ArtifactViewerV2Model,
	message: ArtifactViewerV2Message,
	events: ArtifactViewerV2Events,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: ({ props }) => {
		const viewer = useArtifactViewerStore.getState()
		return {
			// `useRef(`${displayMode}-${crypto.randomUUID()}`)`.
			traceInstanceId: `${props.displayMode}-${crypto.randomUUID()}`,
			readingFocus: viewer.readingFocusByArtifactId[props.artifactId] ?? null,
			foldedHeadingIds: viewer.foldsByArtifactId[props.artifactId] ?? EMPTY_FOLDED_HEADING_IDS,
			sidebarOutlinePreference: viewer.sidebarOutlinePreference,
			isFullscreen: viewer.isFullscreen,
			traceEnabled: useDiagnosticStore.getState().artifactSidePanelTraceEnabled,
			commandPaletteOpen: useCommandPaletteStore.getState().isOpen,
			focusedArea: useFocusStore.getState().focusedArea,
			lastNavWasHotkey: useFocusStore.getState().lastNavWasHotkey,
			editableFocused: editableHasDomFocus(),
			activeOutlineId: useActiveOutlineStore.getState().activeHeadingId,
			sessionId: null,
			routeHeadingId: null,
			routeFullscreen: false,
			layoutReady: { key: '', ready: false },
			commentDeepLink: initialCommentDeepLinkState,
			appliedHeadingId: null,
			contextHeadingId: null,
			headingMenuOpen: false,
			requests: [],
			nextRequestId: 0,
			threads: NO_THREADS,
			deliveryMode: 'send-and-resolve',
			deliveryProgress: idleArtifactFeedbackDelivery,
			resolvingAll: false,
		}
	},
	update: {
		ChangedReadingFocus: ($, { snapshot }) => $.evolve({ readingFocus: snapshot }),
		ChangedFolds: ($, { foldedHeadingIds }) => $.evolve({ foldedHeadingIds }),
		ChangedSidebarOutlinePreference: ($, { preference }) => $.evolve({ sidebarOutlinePreference: preference }),
		ChangedFullscreen: ($, { isFullscreen }) => $.evolve({ isFullscreen }),
		ChangedTraceEnabled: ($, { enabled }) => $.evolve({ traceEnabled: enabled }),
		ChangedCommandPaletteOpen: ($, { open }) => $.evolve({ commandPaletteOpen: open }),
		ChangedFocusedArea: ($, { area }) => $.evolve({ focusedArea: area }),
		ChangedLastNavWasHotkey: ($, { value }) => $.evolve({ lastNavWasHotkey: value }),
		ChangedEditableFocus: ($, { focused }) => $.evolve({ editableFocused: focused }),
		ChangedActiveOutline: ($, { headingId }) => $.evolve({ activeOutlineId: headingId }),
		ChangedSessionId: ($, { sessionId }) => $.evolve({ sessionId }),
		ChangedRouteHeadingId: ($, { headingId }) => $.evolve({ routeHeadingId: headingId }),
		ChangedRouteFullscreen: ($, { fullscreen }) => $.evolve({ routeFullscreen: fullscreen }),
		ChangedDeliveryMode: ($, { mode }) => $.evolve({ deliveryMode: mode }),
		ChangedThreads: ($, { threads }) => $.evolve({ threads }),
		CreatedViewerEditor: ($, { editor }) => $.emit(ArtifactViewerV2Events.CreatedEditor({ editor })),
		RegisteredViewerHandle: ($, { handle }) =>
			$.emit(ArtifactViewerV2Events.RegisteredPresentationHandle({ handle })),
		QueuedControllerRequest: ($, { request }) => $.evolve(withRequests($.model, [request])),
		SentControllerRequest: ($, { id }) =>
			$.evolve({ requests: (requests) => requests.filter((entry) => entry.id !== id) }),
		// `handleLayoutReady`: the controller completes the presentation change, then this layout counts as ready.
		SettledLayout: ($, { key }) =>
			$.evolve({
				layoutReady: { key, ready: true },
				...withRequests($.model, [Request.CompletedPresentationChange()]),
			}),
		// `syncHeadingDeepLink`: once the heading is revealed, the explicit navigation replaces the captured reading position.
		ResolvedHeadingNavigation: ($, { headingId, found }) =>
			found
				? $.evolve({
						appliedHeadingId: headingId,
						...withRequests($.model, [Request.CancelledPendingRestoration()]),
					})
				: $.model,
		RequestedViewModeForDeepLink: ($, { mode }) => $.emit(ArtifactViewerV2Events.RequestedViewMode({ mode })),
		RevealedRail: ($, reveal) => $.evolve({ commentDeepLink: applyRailReveal($.model.commentDeepLink, reveal) }),
		RequestedRailOpen: ($) => $.evolve({ commentDeepLink: requestRailOpen($.model.commentDeepLink) }),
		AppliedRailOpenRequest: ($) =>
			$.evolve({
				commentDeepLink: clearRailOpenRequest($.model.commentDeepLink),
				...withRequests($.model, [Request.RequestedOpenCommentRail()]),
			}),
		ClearedRailReveal: ($) => $.evolve({ commentDeepLink: clearRailReveal($.model.commentDeepLink) }),
		RequestedCopyThreadLink: ($, { rootId }) =>
			$.run(CopyThreadLink.make({ artifactId: $.props.artifactId, displayMode: $.props.displayMode, rootId })),
		RequestedInspectGuestIdentity: ($, { commentId }) =>
			$.props.review === null ? $.model : $.run(InspectGuestIdentity.make({ review: $.props.review, commentId })),
		PickedViewMode: ($, { mode }) => $.emit(ArtifactViewerV2Events.RequestedViewMode({ mode })),
		ClickedSearchButton: ($) => $.emit(ArtifactViewerV2Events.RequestedSearchToggle()),
		PickedVersionSource: ($, { id }) => $.emit(ArtifactViewerV2Events.PickedVersionSource({ id })),
		PickedVersionDestination: ($, { id }) => $.emit(ArtifactViewerV2Events.PickedVersionDestination({ id })),
		ClickedRetryVersions: ($) => $.emit(ArtifactViewerV2Events.RequestedVersionRetry()),
		ReportedContextTarget: ($, { headingId }) => $.evolve({ contextHeadingId: headingId }),
		// Radix did not open the menu when the click was not on a heading: the menu draws nothing then (its content needs `contextHeadingId`).
		RequestedOpenHeadingMenu: ($) => $.evolve({ headingMenuOpen: true }),
		RequestedCloseHeadingMenu: ($) => $.evolve({ headingMenuOpen: false }),
		PickedCopyHeadingLink: ($) => {
			const { contextHeadingId } = $.model
			const closed = $.evolve({ headingMenuOpen: false })
			return contextHeadingId === null
				? closed
				: closed.run(
						CopyHeadingLink.make({
							artifactId: $.props.artifactId,
							headingId: contextHeadingId,
							displayMode: $.props.displayMode,
						}),
					)
		},
		// `execute(mode)`: nothing while pending; a copy-only capability copies; any other delivers.
		RequestedDeliver: ($, { mode }) => {
			const input = sendInputOf($.props, $.model)
			if (input === null) {
				return $.model
			}
			const step = executeCommentSend($.model.deliveryProgress, input, mode)
			const evolved = $.evolve({ deliveryProgress: step.progress })
			return step.run === null ? evolved : evolved.run(RunDeliveryStep.make({ run: step.run }))
		},
		RequestedCopyComments: ($) => {
			const input = sendInputOf($.props, $.model)
			if (input === null) {
				return $.model
			}
			const step = copyComments($.model.deliveryProgress, input)
			const evolved = $.evolve({ deliveryProgress: step.progress })
			return step.run === null ? evolved : evolved.run(RunDeliveryStep.make({ run: step.run }))
		},
		PickedDeliveryMode: ($, { mode }) => $.run(SetDeliveryMode.make({ mode })),
		RequestedResolveSentComments: ($) => {
			const input = sendInputOf($.props, $.model)
			if (input === null) {
				return $.model
			}
			const step = resolveSentComments($.model.deliveryProgress, input)
			const evolved = $.evolve({ deliveryProgress: step.progress })
			return step.run === null ? evolved : evolved.run(RunDeliveryStep.make({ run: step.run }))
		},
		RequestedResolveAllComments: ($) => {
			const input = sendInputOf($.props, $.model)
			if (input === null || !canResolveAllComments($.model.resolvingAll, $.model.threads)) {
				return $.model
			}
			return $.evolve({ resolvingAll: true }).run(ResolveAllComments.make({ input }))
		},
		// The hotkey's callback: answered only while nothing is pending and there are threads.
		PressedSendCommentsHotkey: ($) => {
			const input = sendInputOf($.props, $.model)
			if (input === null || $.model.deliveryProgress.pending || $.model.threads.length === 0) {
				return $.model
			}
			const step = executeCommentSend($.model.deliveryProgress, input, $.model.deliveryMode)
			const evolved = $.evolve({ deliveryProgress: step.progress })
			return step.run === null ? evolved : evolved.run(RunDeliveryStep.make({ run: step.run }))
		},
		CompletedDeliveryStep: ($, { outcome }) =>
			$.evolve({ deliveryProgress: settleArtifactFeedbackDelivery(outcome) }),
		CompletedResolveAllComments: ($) => $.evolve({ resolvingAll: false }),
	},
	subscriptions: ({ props, model }) => {
		const { artifactId, displayMode } = props
		const capability = capabilityOf(props)
		const palette =
			capability === null
				? []
				: commentSendPaletteActions({
						capability,
						threadCount: model.threads.length,
						pending: model.deliveryProgress.pending,
						resolvingAll: model.resolvingAll,
						send: () => undefined,
						copy: () => undefined,
						sendAndResolve: () => undefined,
						resolveAll: () => undefined,
					})
		const hotkeyScopes = hotkeyScopesOf(displayMode)
		return [
			Subscription.make('trace-identity', [model.traceInstanceId], ([instanceId]) =>
				heldStream({
					hold: () => {
						artifactSidePanelTrace.record('viewer-composition-mount', { displayMode, instanceId })
						return () => {
							artifactSidePanelTrace.record('viewer-composition-unmount', { displayMode, instanceId })
							releaseArtifactTraceInstance(instanceId)
						}
					},
				}),
			),
			Subscription.make('reading-focus', [artifactId], ([id]) =>
				zustandStream(useArtifactViewerStore, (state) => state.readingFocusByArtifactId[id] ?? null).pipe(
					Stream.map((snapshot) => Msg.ChangedReadingFocus({ snapshot })),
				),
			),
			Subscription.make('folds', [artifactId], ([id]) =>
				zustandStream(
					useArtifactViewerStore,
					(state) => state.foldsByArtifactId[id] ?? EMPTY_FOLDED_HEADING_IDS,
				).pipe(Stream.map((foldedHeadingIds) => Msg.ChangedFolds({ foldedHeadingIds }))),
			),
			Subscription.make(
				'sidebar-outline-preference',
				zustandStream(useArtifactViewerStore, (state) => state.sidebarOutlinePreference).pipe(
					Stream.map((preference) => Msg.ChangedSidebarOutlinePreference({ preference })),
				),
			),
			Subscription.make(
				'fullscreen',
				zustandStream(useArtifactViewerStore, (state) => state.isFullscreen).pipe(
					Stream.map((isFullscreen) => Msg.ChangedFullscreen({ isFullscreen })),
				),
			),
			Subscription.make(
				'trace-enabled',
				zustandStream(useDiagnosticStore, (state) => state.artifactSidePanelTraceEnabled).pipe(
					Stream.map((enabled) => Msg.ChangedTraceEnabled({ enabled })),
				),
			),
			Subscription.make(
				'command-palette-open',
				zustandStream(useCommandPaletteStore, (state) => state.isOpen).pipe(
					Stream.map((open) => Msg.ChangedCommandPaletteOpen({ open })),
				),
			),
			Subscription.make(
				'focused-area',
				zustandStream(useFocusStore, (state) => state.focusedArea).pipe(
					Stream.map((area) => Msg.ChangedFocusedArea({ area })),
				),
			),
			Subscription.make(
				'last-nav-was-hotkey',
				zustandStream(useFocusStore, (state) => state.lastNavWasHotkey).pipe(
					Stream.map((value) => Msg.ChangedLastNavWasHotkey({ value })),
				),
			),
			Subscription.make(
				'editable-focus',
				editableFocusStream().pipe(Stream.map((focused) => Msg.ChangedEditableFocus({ focused }))),
			),
			Subscription.make(
				'active-outline',
				zustandStream(useActiveOutlineStore, (state) => state.activeHeadingId).pipe(
					Stream.map((headingId) => Msg.ChangedActiveOutline({ headingId })),
				),
			),
			Subscription.make(
				'session-id',
				pathParamStream('sessionId').pipe(
					Stream.map((sessionId) => Msg.ChangedSessionId({ sessionId: sessionId ?? null })),
				),
			),
			Subscription.make(
				'route-heading-id',
				searchParamStream('headingId').pipe(
					Stream.map((headingId) =>
						Msg.ChangedRouteHeadingId({
							headingId: typeof headingId === 'string' && headingId ? headingId : null,
						}),
					),
				),
			),
			Subscription.make(
				'route-fullscreen',
				searchParamStream('fullscreen').pipe(
					Stream.map((fullscreen) => Msg.ChangedRouteFullscreen({ fullscreen: Boolean(fullscreen) })),
				),
			),
			// `CommentRailOpenRequestApplier`: one frame after the request, open the rail and clear the request.
			model.commentDeepLink.railOpenRequested &&
				Subscription.make(
					'rail-open-request',
					Stream.fromEffect(
						Effect.callback<Message>((resume) => {
							const frame = requestAnimationFrame(() =>
								resume(Effect.succeed(Msg.AppliedRailOpenRequest())),
							)
							return Effect.sync(() => cancelAnimationFrame(frame))
						}),
					),
				),
			capability !== null &&
				Subscription.make(
					'delivery-mode',
					deliveryModeStream().pipe(Stream.map((mode) => Msg.ChangedDeliveryMode({ mode }))),
				),
			// `useCommandPaletteAction`, once per action that is enabled.
			...palette
				.filter((entry) => entry.action.enabled !== false)
				.map((entry) =>
					Subscription.make(`palette-${entry.action.id}`, [entry.action.label], () =>
						commandPaletteSelectionStream(
							{ id: entry.action.id, label: entry.action.label, shortcut: entry.action.shortcut },
							() => paletteMessageOf(entry.action.id, capability?.kind === 'copy'),
						),
					),
				),
			capability !== null &&
				commentSendHotkeyEnabled({ threadCount: model.threads.length }) &&
				Subscription.make('send-comments-hotkey', [hotkeyScopes.join(',')], () =>
					commentSendHotkeyStream(hotkeyScopes).pipe(Stream.map(() => Msg.PressedSendCommentsHotkey())),
				),
		]
	},
	view: (h, model) => {
		const props = h.props
		const actionsMenu = h.slots.actionsMenu
		const search = h.slots.search
		return ArtifactController(h, {
			// The view builds new ports each time and they hold closures: props equality must not hash them (the stores and the DOM hang off them).
			props: {
				ports: Equal.byReferenceUnsafe(portsOf(props, model)),
				hotkeys: hotkeyStream satisfies ArtifactHotkeyStream,
			},
			onEmit: {
				ResolvedHeadingLinkNavigation: ({ headingId, found }) =>
					Msg.ResolvedHeadingNavigation({ headingId, found }),
			},
			view: (controller) => frameOf(h, { props, model, controller, actionsMenu, search }),
		})
	},
})

// What a palette action sends when it is picked: the owner's own messages (the hook's `send`, `copy`, `sendAndResolve` and `resolveAll`).
const paletteMessageOf = (id: string, copyOnly: boolean): Message => {
	if (id === SEND_ALL_COMMENTS_ID) {
		return copyOnly ? Msg.RequestedCopyComments() : Msg.RequestedDeliver({ mode: 'send' })
	}
	if (id === SEND_ALL_COMMENTS_AND_RESOLVE_ID) {
		return Msg.RequestedDeliver({ mode: 'send-and-resolve' })
	}
	return Msg.RequestedResolveAllComments()
}

// ---------------------------------------------------------------------------------------------------------------------
// The frame: `ArtifactViewerFrame`, drawn in the closure of the controller
// ---------------------------------------------------------------------------------------------------------------------

interface FrameInput {
	readonly props: Props
	readonly model: Model
	readonly controller: ControllerParts
	readonly actionsMenu: View.Outlet
	readonly search: View.Outlet
}

const frameOf = (h: H, input: FrameInput) => {
	const { props, model, controller } = input
	const { artifactId, review, displayMode, viewMode } = props
	const { reviewScope, scope, navigationEnabled } = navigationOf(props, model)
	const renderedActive = viewMode === 'rendered'
	const delivery = review?.delivery ?? null
	const capability = capabilityOf(props)
	const hasThreads = controller.threads.length > 0 || controller.resolvedThreads.length > 0
	const layoutKey = `${displayMode}:${controller.presentationChangeRevision}:${viewMode}:${controller.outlineOpen}:${controller.commentRailOpen}`
	const layoutReady = model.layoutReady.key === layoutKey && model.layoutReady.ready
	// URL fullscreen intent precedes the authoritative store update. Consume heading/comment navigation only from the destination presentation.
	const consumeEnabled =
		model.routeFullscreen || model.isFullscreen ? displayMode === 'fullscreen' : displayMode === 'sidebar'
	const traceSnapshotKey = [
		controller.outlineOpen,
		controller.commentRailOpen,
		controller.threads.length,
		controller.resolvedThreads.length,
		controller.outlineItems.length,
		controller.blocks.length,
	].join(':')
	const headingId = model.routeHeadingId
	const navigatesToHeading =
		consumeEnabled && layoutReady && headingId !== null && model.appliedHeadingId !== headingId

	const shell = controller.viewerContainer(ArtifactViewerV2Shell(h)).children(
		// The coordinators draw nothing: the deep link applier, the requests the controller still has to hear, and the trace.
		CommentDeepLinkRouteApplier(h, {
			props: {
				artifactId,
				consumeEnabled,
				ready: controller.deepLinkReady && (review?.commentsReady ?? true),
				navigationReady: !renderedActive || layoutReady,
				viewMode,
				threads: controller.threads,
				resolvedThreads: controller.resolvedThreads,
			},
			onEmit: {
				RequestedViewMode: ({ mode }) => Msg.RequestedViewModeForDeepLink({ mode }),
				RequestedOpenCommentRail: () => queue(Request.RequestedOpenCommentRail()),
				RequestedRailReveal: (reveal) => Msg.RevealedRail(reveal),
				RequestedRailOpen: () => Msg.RequestedRailOpen(),
				RequestedCancelPendingRestoration: () => queue(Request.CancelledPendingRestoration()),
				RequestedRevealInDocument: ({ rootId }) => queue(Request.RequestedRevealThread({ rootId })),
			},
		}),
		model.requests.map((entry) =>
			ArtifactControllerSend(h, {
				key: `request-${entry.id}`,
				props: { request: entry.request },
				onEmit: { Sent: () => Msg.SentControllerRequest({ id: entry.id }) },
			}),
		),
		navigatesToHeading
			? ArtifactControllerSend(h, {
					key: `heading-${headingId}:${controller.editor === null ? 'none' : 'editor'}:${controller.outlineItems.length}:${controller.blocks.length}`,
					props: { request: Request.RequestedHeadingLinkNavigation({ headingId }) },
					onEmit: { Sent: () => undefined },
				})
			: null,
		ArtifactHostEscape(h, {
			props: {
				scope,
				reviewScope,
				enabled:
					displayMode === 'sidebar' &&
					(!renderedActive || !controller.targetActive || controller.hostEscapeReady),
			},
		}),
		model.traceEnabled
			? h.span
					.key(`trace-${traceSnapshotKey}`)
					.attr('hidden', '')
					.onMount(
						RecordPanelGates({
							instanceId: model.traceInstanceId,
							displayMode,
							outlineOpen: controller.outlineOpen,
							commentRailOpen: controller.commentRailOpen,
							openThreadCount: controller.threads.length,
							resolvedThreadCount: controller.resolvedThreads.length,
							hasThreads,
							defaultActiveHeadingId: controller.outlineItems[0]?.id ?? null,
							outlineCount: controller.outlineItems.length,
							blockCount: controller.blocks.length,
						}),
					)
			: null,
		delivery !== null && displayMode === 'sidebar' && model.sessionId !== null && capability !== null
			? h.span
					.key(`tray-${model.sessionId}`)
					.attr('hidden', '')
					.onMount(
						HostDeliveryTray({
							sessionId: model.sessionId,
							tray: {
								capability,
								mode: model.deliveryMode,
								count: model.threads.length,
								pending: model.deliveryProgress.pending,
								error: model.deliveryProgress.error,
								canResolveSentComments: canResolveSentComments(model.deliveryProgress),
							},
						}).pipe(Mount.map(trayMessageOf)),
					)
			: null,
		// `registerHandle`, `syncExternalEditor` and the threads the delivery reads.
		h.span.attr('hidden', '').onMount(
			ReportViewer({
				editor: controller.editor,
				threads: controller.threads,
				handle: controller.presentationHandle,
			}).pipe(
				Mount.map((report) => {
					if (report.type === 'editor') {
						return Msg.CreatedViewerEditor({ editor: report.editor })
					}
					return report.type === 'threads'
						? Msg.ChangedThreads({ threads: report.threads })
						: Msg.RegisteredViewerHandle({ handle: report.handle })
				}),
			),
		),
		!renderedActive
			? ArtifactControllerSend(h, {
					key: `presentation-${displayMode}:${controller.presentationChangeRevision}`,
					props: { request: Request.CompletedPresentationChange() },
					onEmit: { Sent: () => undefined },
				})
			: null,
		h.span.attr('hidden', '').onMount(BindViewerTrace({ instanceId: model.traceInstanceId })),
		headerOf(h, input, hasThreads),
		h.span
			.attr('data-focus-debug-artifact-instance', displayMode)
			.attr('data-focus-debug-navigation-enabled', String(navigationEnabled))
			.attr('hidden', ''),
		controller.sync(h.span.attr('hidden', '')),
		viewMode === 'rendered' ? renderedBodyOf(h, input, { hasThreads, layoutKey, delivery }) : null,
		viewMode === 'raw' ? rawBodyOf(h, input) : null,
		viewMode === 'diff' ? diffBodyOf(h, props) : null,
	)

	return ArtifactTargetHotkeyBoundary(h, {
		props: {
			active:
				renderedActive &&
				artifactReviewScopeActive({ targetActive: controller.targetActive, navigationEnabled }),
			scope: reviewScope,
		},
		view: () => shell,
	})
}

// `ArtifactViewerHeader`.
const headerOf = (h: H, input: FrameInput, _hasThreads: boolean) => {
	const { props, actionsMenu } = input
	if (props.hideHeader) {
		return null
	}
	const { viewMode, fileName, versionDiff, content } = props
	const viewOptions = getArtifactViewerViewOptions(fileName, props.showDiffTab ?? true).map((option) =>
		option.value === 'diff' ? { ...option, disabled: versionDiff === undefined } : option,
	)
	return h.div.class('flex h-12 items-center gap-2 border-b border-border bg-background px-2').children(
		ArtifactViewerTabs(h, {
			value: viewMode,
			onValueChange: (mode) => Msg.PickedViewMode({ mode }),
			fileName,
			variant: 'underline',
			views: viewOptions,
		}),
		viewMode === 'diff' && versionDiff
			? ArtifactVersionSelectors(h, {
					model: versionDiff,
					onSourceChange: (id) => Msg.PickedVersionSource({ id }),
					onDestinationChange: (id) => Msg.PickedVersionDestination({ id }),
				})
			: null,
		actionsMenu,
		(props.searchEnabled ?? true) && props.showSearchButton
			? Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
					.on('click', Msg.ClickedSearchButton())
					.attr('aria-label', 'Search in artifact')
					.children(Icon(h, 'Search', Search, { class: 'h-3 w-3' }))
			: null,
		ContentCopyButton(h, { key: 'copy', content }),
	)
}

// `RenderedArtifactBody`.
const renderedBodyOf = (
	h: H,
	input: FrameInput,
	extra: {
		readonly hasThreads: boolean
		readonly layoutKey: string
		readonly delivery: ArtifactReview['delivery']
	},
) => {
	const { props, model, controller, search } = input
	const { artifactId, review, displayMode, fileName } = props
	const { hasThreads, layoutKey, delivery } = extra
	const persistence = review?.persistence ?? null
	const capability = capabilityOf(props)
	const currentUserDisplayName = review?.currentUserDisplayName ?? controller.currentUserDisplayName
	const showRail = review !== null && hasThreads && controller.commentRailOpen
	const outline = controller.outlineOpen
		? ArtifactOutline(h, {
				items: controller.outlineItems,
				activeItemId: model.activeOutlineId ?? controller.outlineItems[0]?.id ?? null,
				onItemClick: (item) => queue(Request.ClickedOutlineItem({ item })),
			})
		: undefined
	const rail =
		showRail && review !== null
			? ArtifactCommentRail(h, {
					props: {
						artifactId,
						fileName,
						delivery,
						threads: controller.threads,
						resolvedThreads: controller.resolvedThreads,
						replyComposerRootId: controller.replyComposerRootId,
						submitReply: persistence ? controller.submitReply : undefined,
						canResolveThread: delivery !== null,
						canReopenThread: delivery !== null,
						currentUserDisplayName,
						currentUserAvatarUrl: controller.currentUserAvatarUrl,
						currentUserId: review.identity.userId,
						editComment: persistence?.editComment,
						deleteComment: persistence?.deleteComment,
						canModeratePublicComments: review.canModeratePublicComments,
						canInspectGuestIdentity: review.onInspectGuestIdentity !== undefined,
						deepLinkReveal: model.commentDeepLink.railReveal,
					},
					onEmit: {
						RequestedActivateThread: ({ rootId, reveal }) =>
							queue(Request.RequestedActivateThread({ rootId, reveal })),
						HoveredThread: ({ rootId }) => queue(Request.RequestedHoverThread({ rootId })),
						RequestedOpenReplyComposer: ({ rootId }) =>
							queue(Request.RequestedOpenReplyComposer({ rootId })),
						RequestedCloseReplyComposer: () => queue(Request.RequestedCloseReplyComposer()),
						RequestedResolveThread: ({ rootId }) => queue(Request.RequestedResolveThread({ rootId })),
						RequestedReopenThread: ({ rootId }) => queue(Request.RequestedReopenThread({ rootId })),
						RequestedInspectGuestIdentity: ({ commentId }) =>
							Msg.RequestedInspectGuestIdentity({ commentId }),
						AppliedDeepLinkReveal: () => Msg.ClearedRailReveal(),
						RequestedCopyThreadLink: ({ rootId }) => Msg.RequestedCopyThreadLink({ rootId }),
					},
					slots: {
						children:
							delivery !== null && capability !== null
								? BulkDelivery(h, { key: 'bulk-delivery', capability, model })
								: undefined,
					},
				})
			: undefined

	const document = controller.documentScroll(ArtifactDocument(h)).children(
		searchSlotOf(h, props.hasSearchBar, search),
		controller.search.isOpen
			? h.div.class('artifact-viewer-v2-search').children(
					ArtifactSearchBar(h, {
						query: controller.search.query,
						totalMatches: controller.search.totalMatches,
						currentIndex: controller.search.currentIndex,
						parts: {
							queryInput: controller.searchInput,
							previous: controller.searchPrevious,
							next: controller.searchNext,
							close: controller.searchClose,
						},
					}),
				)
			: null,
		ToggleButton(h, controller, {
			key: 'outline-toggle',
			cornerClass: 'artifact-viewer-v2-document-corner',
			buttonClass: 'artifact-viewer-v2-outline-toggle h-6 w-6',
			label: 'Toggle document outline',
			open: controller.outlineOpen,
			request: Request.ToggledOutline(),
			icon: 'outline',
			tooltip: 'Toggle document outline',
			shortcut: '⇧O',
		}),
		review !== null && hasThreads
			? ToggleButton(h, controller, {
					key: 'comment-rail-toggle',
					cornerClass: 'artifact-viewer-v2-document-corner artifact-viewer-v2-document-corner-right',
					buttonClass: 'artifact-viewer-v2-comment-toggle h-6 w-6',
					label: 'Toggle comment rail',
					open: controller.commentRailOpen,
					request: Request.ToggledCommentRail(),
					icon: 'rail',
					tooltip: 'Toggle comment rail',
					shortcut: '⇧C',
				})
			: null,
		ArtifactCommentDocumentLayer(h, {
			props: {
				editor: controller.editor,
				blocks: controller.blocks,
				threads: controller.threads,
				highlights: controller.highlights,
			},
			onEmit: {
				RequestedActivateThread: ({ rootId, reveal }) =>
					queue(Request.RequestedActivateThread({ rootId, reveal })),
				RequestedComposeBlock: ({ block }) =>
					persistence ? queue(Request.RequestedCompose({ block })) : undefined,
				HoveredThread: ({ rootId }) => queue(Request.RequestedHoverThread({ rootId })),
			},
			slots: { document: headingMenuOf(h, input) },
		}),
	)

	// The rail's scroll holder: the body wrapper, which holds the rail (the controller only queries it for a thread's card).
	return controller.rail(h.div.class('flex min-h-0 flex-1')).children(
		ArtifactViewerWorkspace(h, {
			key: 'rendered-workspace',
			props: {
				hasOutline: controller.outlineOpen,
				hasRail: showRail,
				layoutId: displayMode,
				layoutReadyKey: layoutKey,
				trace: artifactSidePanelTrace,
				traceInstanceId: model.traceInstanceId,
			},
			onEmit: { Settled: () => Msg.SettledLayout({ key: layoutKey }) },
			slots: { outline, document, rail },
		}),
		persistence
			? [
					ArtifactSelectionToolbar(h, {
						selectionToolbar: controller.selectionToolbar,
						commentSelection: () => queue(Request.ClickedCommentSelection()),
						dismissSelection: () => queue(Request.RequestedDismissSelection()),
						submitVerdict: (kind) => queue(Request.RequestedVerdict({ kind })),
					}),
					ArtifactCommentComposer(h, {
						artifactId,
						composer: controller.composer,
						submitComment: controller.submitComment,
						currentUserDisplayName,
						currentUserAvatarUrl: controller.currentUserAvatarUrl,
						onCloseComposer: () => queue(Request.RequestedCloseComposer()),
						onDismissTarget: () => queue(Request.RequestedDismissComposer()),
						onSubmitVerdict: (kind) => queue(Request.RequestedVerdict({ kind })),
					}),
				]
			: null,
	)
}

// The document with its heading context menu (React's `ContextMenu` around a `div.contents`).
const headingMenuOf = (h: H, input: FrameInput) => {
	const { model, controller } = input
	return ContextMenu(h, {
		key: 'heading-menu',
		props: {
			items: [{ value: COPY_HEADING_LINK_VALUE, label: 'Copy link to header' }],
			open: model.headingMenuOpen,
		},
		onEmit: {
			RequestedOpen: () => Msg.RequestedOpenHeadingMenu(),
			RequestedClose: () => Msg.RequestedCloseHeadingMenu(),
			Picked: () => Msg.PickedCopyHeadingLink(),
		},
		view: (contextMenu) =>
			h.div.class('contents').children(
				model.contextHeadingId
					? ContextMenuContent(h, contextMenu, {
							children: [
								ContextMenuItem(h, contextMenu, { value: COPY_HEADING_LINK_VALUE }).children(
									Icon(h, 'Link', Link, { class: 'h-4 w-4' }),
									'Copy link to header',
								),
							],
						})
					: null,
				ContextMenuTrigger(
					h,
					contextMenu,
					h.div
						.class('contents')
						.onMount(
							TrackHeadingContext().pipe(
								Mount.map(({ headingId }) => Msg.ReportedContextTarget({ headingId })),
							),
						)
						.children(
							MarkdownViewerV2(h, {
								editor: controller.editor,
								onFoldToggle: (headingId) => queue(Request.ToggledFold({ headingId })),
								showFocusHotkeys: controller.showFocusHotkeys,
								focusHotkeysCollapsed: controller.focusHotkeysCollapsed,
								onToggleFocusHotkeys: () => queue(Request.ToggledFocusHotkeys()),
							}),
						),
				),
			),
	})
}

// `RawArtifactBody`.
const rawBodyOf = (h: H, input: FrameInput) => {
	const { props, search } = input
	return ArtifactViewerWorkspace(h, {
		key: 'raw-workspace',
		props: { hasOutline: false, hasRail: false, layoutId: `${props.displayMode}-raw` },
		onEmit: { Settled: () => undefined },
		slots: {
			document: ArtifactDocument(h).children(
				searchSlotOf(h, props.hasSearchBar, search),
				RawArtifactView(h, {
					content: props.content,
					fileName: props.fileName,
					searchQuery: props.searchQuery,
					searchCurrentMatch: props.searchCurrentMatch,
				}),
			),
		},
	})
}

// `DiffArtifactBody`.
const diffBodyOf = (h: H, props: Props) =>
	ArtifactViewerWorkspace(h, {
		key: 'diff-workspace',
		props: { hasOutline: false, hasRail: false, layoutId: `${props.displayMode}-diff` },
		onEmit: { Settled: () => undefined },
		slots: { document: ArtifactDocument(h).children(VersionDiffView(h, props.versionDiff)) },
	})

// ---------------------------------------------------------------------------------------------------------------------
// The exported viewer: keyed by artifact, so a different artifact starts all of the state over
// ---------------------------------------------------------------------------------------------------------------------

const ArtifactViewerV2RootMessage = UiSchema.TaggedEnum({ ForwardedEvent: { event: opaque<ViewerEvent>() } })

/**
 * Riptide UI wired leaf for Artifact Viewer V2, shared by the signed-in app and public share links. Builds the controller ports from app I/O
 * (hotkey scopes, focus store, router) plus the caller's `review`, and draws the shared shells over the controller's view-model.
 *
 * Keyed by artifact so all viewer state resets cleanly when a different artifact opens. New content for the same artifact does not remount:
 * the controller swaps it into the live editor, which keeps the comment rail open state and filter, reply drafts and scroll across agent writes.
 */
export const ArtifactViewerV2 = Html.component({
	name: 'ArtifactViewerV2',
	props: ArtifactViewerV2Props,
	model: Schema.Struct({}),
	message: ArtifactViewerV2RootMessage,
	events: ArtifactViewerV2Events,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ForwardedEvent: ($, { event }) => $.emit(event),
	},
	view: (h) =>
		ArtifactViewerV2Composition(h, {
			// Keyed by artifact only: the controller swaps new content into the live editor, so agent writes keep the viewer's state.
			key: h.props.artifactId,
			props: h.props,
			onEmit: (event) => ArtifactViewerV2RootMessage.ForwardedEvent({ event }),
			slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
		}),
})
