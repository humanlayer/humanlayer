import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import {
	type ArtifactCommentEditInput,
	type ArtifactCommentPersistence,
	type CommentThreadBucket,
	type Editor,
	useActiveOutlineStore,
} from '@humanlayer/ui/artifact-viewer-v2'
import { ArtifactSelectionToolbar } from '@humanlayer/ui/artifact-viewer-v2/comments/ArtifactSelectionToolbar.ui'
import {
	ArtifactController,
	ArtifactControllerMessage,
	type ArtifactControllerPortsUi,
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
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { CustomLanguageRendererUi, CustomLanguageRenderersUi } from '@humanlayer/ui/markdown-viewer/CodeBlock.ui'
import type { ArtifactSearchCurrentMatch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import { eq } from '@tanstack/db'
import { Effect, Equal, Queue, Schema, Stream } from 'effect'
import { MessageSquareText, Search, TableOfContents } from 'lucide'

import type { ArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { TaskArtifactViewer } from '@/components/TaskArtifactViewer.ui'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

import { ArtifactVersionSelectors } from './ArtifactVersionSelectors.ui'
import { ArtifactCommentComposer } from './comments/ArtifactCommentComposer.ui'
import { ArtifactCommentDocumentLayer } from './comments/ArtifactCommentDocumentLayer.ui'
import { ArtifactCommentRail } from './comments/ArtifactCommentRail.ui'
import { ArtifactTargetHotkeyBoundary } from './comments/ArtifactTargetHotkeyBoundary.ui'
import { createArtifactCommentV2Actions } from './comments/commentActions'
import { ArtifactBulkDelivery } from './delivery/ArtifactBulkDelivery.ui'
import type { ArtifactVersionsState } from './useArtifactVersions.ui'
import {
	applyRailReveal,
	clearRailOpenRequest,
	clearRailReveal,
	CommentDeepLinkRouteApplier,
	copyCommentThreadLink,
	type CommentDeepLinkState,
	initialCommentDeepLinkState,
	requestRailOpen,
} from './useCommentDeepLink.ui'

// The port of `ArtifactViewerV2`, Riptide Cloud's wired leaf for Artifact Viewer V2.
//
//   ArtifactViewerV2(h, {
//     props: { artifactId, taskId, resourceOwnerUserId, content, fileName, viewMode, searchQuery?, searchCurrentMatch?,
//              searchEnabled?, showSearchButton?, hideHeader?, hasSearchBar?, versionDiff? },
//     onEmit: { RequestedViewMode: ({ mode }) => msg, RequestedSearchToggle, CreatedEditor: ({ editor }) => msg,
//               PickedVersionSource: ({ id }) => msg, PickedVersionDestination: ({ id }) => msg, RequestedVersionRetry },
//     slots: { actionsMenu?, search? },
//   })
//
// What React took as callbacks, refs and children:
//   - `onViewModeChange` is `RequestedViewMode`; `onSearchToggleRequest` is `RequestedSearchToggle` (pass `showSearchButton: true`
//     when a handler was given).
//   - `externalEditorRef` is `CreatedEditor`, sent each time the viewer has a new editor (React cleared the ref when the viewer went away,
//     which no event can say).
//   - `children` is the `search` slot (pass `hasSearchBar: true` with it, as React's `children` were truthy); `actionsMenu` is the
//     `actionsMenu` slot.
//   - `versionDiff` is the state `artifactVersionsStream` reports (no callbacks): its pickers and retry button are the three events above.
//     The version diff reads the diff style from a `DiffStyleProvider` above (`unified` without one).
//   - The viewer is keyed by artifact and content, as React's `key` was, so a change of either starts all of its state over.
// Deviation: the comment rail's scroll holder is the rendered body's wrapper (the rail's `<aside>` is inside its component).

const NO_ROWS: ArtifactComment[] = []
const NO_AUTHORS: ReadonlyMap<string, { displayName?: string; avatarUrl?: string }> = new Map()

interface Persistence extends ArtifactCommentPersistence {
	readonly editComment: (input: ArtifactCommentEditInput) => unknown
	readonly deleteComment: (input: { commentId: string; memberIds?: string[] }) => unknown
}

// What the controller writes through until the sync context arrives (React threw without one).
const NO_PERSISTENCE: Persistence = {
	createComment: () => undefined,
	deleteComment: () => undefined,
	createReply: () => undefined,
	editComment: () => undefined,
	resolveComment: () => undefined,
}

const NO_USER_INFO: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	advancedMetricsAvailable: false,
	advancedMetricsVisible: false,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const renderTaskArtifact: CustomLanguageRendererUi = (h, { code }) =>
	TaskArtifactViewer(h, { key: code, props: { code } })

export const cloudLanguageRenderersUi: CustomLanguageRenderersUi = new Map([['task-artifact', renderTaskArtifact]])

type ControllerParts = Component.Headless.Parts<typeof ArtifactController>
type H = Html.H<Message>

export const ArtifactViewerV2Props = Schema.Struct({
	artifactId: Schema.String,
	taskId: Schema.String,
	resourceOwnerUserId: Schema.String,
	content: Schema.String,
	fileName: Schema.String,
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
})
type Props = typeof ArtifactViewerV2Props.Type

export const ArtifactViewerV2Events = UiSchema.TaggedEnum({
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggle: {},
	CreatedEditor: { editor: opaque<Editor>() },
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	RequestedVersionRetry: {},
})
type ViewerEvent = typeof ArtifactViewerV2Events.Type

interface QueuedRequest {
	readonly id: number
	readonly request: ArtifactControllerRequest
}

type IdentityMap = ReadonlyMap<string, { displayName?: string; avatarUrl?: string }>

const ArtifactViewerV2Message = UiSchema.TaggedEnum({
	// Facts the stores, the sync context and the queries report: what the hooks of the composition read.
	ChangedLastNavWasHotkey: { value: Schema.Boolean },
	ChangedActiveOutline: { headingId: Schema.NullOr(Schema.String) },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedIdentityMap: { identityMap: opaque<IdentityMap>() },
	ChangedPersistence: { persistence: opaque<Persistence>() },
	ChangedComments: { rows: opaque<ArtifactComment[]>(), ready: Schema.Boolean },
	CreatedViewerEditor: { editor: opaque<Editor>() },
	// Requests for the controller: a descendant of its owner sends them (`ArtifactControllerSend`).
	QueuedControllerRequest: { request: opaque<ArtifactControllerRequest>() },
	SentControllerRequest: { id: Schema.Number },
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
	// The header and the body.
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	ClickedSearchButton: {},
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	ClickedRetryVersions: {},
})
type Message = typeof ArtifactViewerV2Message.Type
const Msg = ArtifactViewerV2Message
const Request = ArtifactControllerMessage

const ArtifactViewerV2Model = Schema.Struct({
	lastNavWasHotkey: Schema.Boolean,
	activeOutlineId: Schema.NullOr(Schema.String),
	userInfo: opaque<UserInfoState>(),
	identityMap: opaque<IdentityMap>(),
	persistence: opaque<Persistence>(),
	rows: opaque<ArtifactComment[]>(),
	commentsReady: Schema.Boolean,
	commentDeepLink: opaque<CommentDeepLinkState>(),
	requests: opaque<ReadonlyArray<QueuedRequest>>(),
	nextRequestId: Schema.Number,
})
type Model = typeof ArtifactViewerV2Model.Type

// ---------------------------------------------------------------------------------------------------------------------
// What the composition derived
// ---------------------------------------------------------------------------------------------------------------------

// The ports of the controller, built as `ArtifactViewerV2Composition` built them. Cloud renders on the artifact detail route
// and never gates navigation: no command palette or keyboard pane arbitration.
const portsOf = (props: Props, model: Model): ArtifactControllerPortsUi => {
	const reviewScope = HOTKEY_SCOPES.ARTIFACT_V2_REVIEW
	const renderedActive = props.viewMode === 'rendered'
	return {
		document: { content: props.content, customLanguageRenderers: cloudLanguageRenderersUi },
		persistence: model.persistence,
		comments: { rows: model.rows, authors: model.identityMap },
		keyboard: {
			documentScopes: [HOTKEY_SCOPES.ARTIFACT_DETAIL, reviewScope],
			toggleScopes: [HOTKEY_SCOPES.ARTIFACT_DETAIL, reviewScope],
			reviewScope,
			enabled: renderedActive,
			navigationEnabled: renderedActive,
			searchEnabled: false,
		},
		focus: {
			lastNavWasHotkey: model.lastNavWasHotkey,
			setLastNavWasHotkey: useFocusStore.getState().setLastNavWasHotkey,
		},
		identity: {
			artifactId: props.artifactId,
			taskId: props.taskId,
			resourceOwnerUserId: props.resourceOwnerUserId,
			organizationId: model.userInfo.dbOrganizationId,
			userId: model.userInfo.userId,
		},
	}
}

const withRequests = (model: Model, requests: ReadonlyArray<ArtifactControllerRequest>) => ({
	requests: [...model.requests, ...requests.map((request, index) => ({ id: model.nextRequestId + index, request }))],
	nextRequestId: model.nextRequestId + requests.length,
})

const queue = (request: ArtifactControllerRequest): Message => Msg.QueuedControllerRequest({ request })

// ---------------------------------------------------------------------------------------------------------------------
// Streams, Commands and Mounts
// ---------------------------------------------------------------------------------------------------------------------

// `useMemo(createArtifactCommentV2Actions(...), [artifactCommentsCollection, client, confirmTx.artifactComments])`: the actions are
// made once per sync context, as the memo made them once per its dependencies.
const persistenceStream = () =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync) =>
			bridgeStream(SyncInternalBridge).pipe(
				Stream.switchMap((internal) =>
					bridgeStream(ApiBridge).pipe(
						Stream.map((api): Persistence => {
							if (sync === null || internal === null) {
								return NO_PERSISTENCE
							}
							return createArtifactCommentV2Actions(
								// SAFETY: the sync context holds the artifact comments collection in the mode the app runs in, as React cast it.
								sync.artifactCommentsCollection as ArtifactCommentsCollection,
								{ comments: api.client.comments },
								internal.confirmTx.artifactComments,
							)
						}),
					),
				),
			),
		),
		Stream.map((persistence) => Msg.ChangedPersistence({ persistence })),
	)

const CopyThreadLink = Command.make(
	'cloud/artifactViewerV2/CopyThreadLink',
	{ args: { artifactId: Schema.String, rootId: Schema.String } },
	({ artifactId, rootId }) => copyCommentThreadLink({ artifactId, rootId }).pipe(Effect.as(Component.noop)),
)

// React's `externalEditorRef`: reports each new editor.
const ReportEditor = Mount.makeStream(
	'cloud/artifactViewerV2/ReportEditor',
	{ args: { editor: opaque<Editor | null>() } },
	(_node: HTMLElement, args, changes) =>
		Stream.callback<{ readonly editor: Editor }>(
			Effect.fnUntraced(function* (queue) {
				let previous: Editor | null = null
				const report = (next: Editor | null) => {
					if (next !== null && next !== previous) {
						Queue.offerUnsafe(queue, { editor: next })
					}
					previous = next
				}
				report(args.editor)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => report(next.editor))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)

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
		readonly request: ArtifactControllerRequest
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

interface FrameInput {
	readonly props: Props
	readonly model: Model
	readonly controller: ControllerParts
	readonly actionsMenu: View.Outlet
	readonly search: View.Outlet
}

const ArtifactViewerV2Composition = Html.component({
	name: 'ArtifactViewerV2Composition',
	props: ArtifactViewerV2Props,
	model: ArtifactViewerV2Model,
	message: ArtifactViewerV2Message,
	events: ArtifactViewerV2Events,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({
		lastNavWasHotkey: useFocusStore.getState().lastNavWasHotkey,
		activeOutlineId: useActiveOutlineStore.getState().activeHeadingId,
		userInfo: NO_USER_INFO,
		identityMap: NO_AUTHORS,
		persistence: NO_PERSISTENCE,
		rows: NO_ROWS,
		commentsReady: false,
		commentDeepLink: initialCommentDeepLinkState,
		requests: [],
		nextRequestId: 0,
	}),
	update: {
		ChangedLastNavWasHotkey: ($, { value }) => $.evolve({ lastNavWasHotkey: value }),
		ChangedActiveOutline: ($, { headingId }) => $.evolve({ activeOutlineId: headingId }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedIdentityMap: ($, { identityMap }) => $.evolve({ identityMap }),
		ChangedPersistence: ($, { persistence }) => $.evolve({ persistence }),
		ChangedComments: ($, { rows, ready }) => $.evolve({ rows, commentsReady: ready }),
		CreatedViewerEditor: ($, { editor }) => $.emit(ArtifactViewerV2Events.CreatedEditor({ editor })),
		QueuedControllerRequest: ($, { request }) => $.evolve(withRequests($.model, [request])),
		SentControllerRequest: ($, { id }) =>
			$.evolve({ requests: (requests) => requests.filter((entry) => entry.id !== id) }),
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
			$.run(CopyThreadLink.make({ artifactId: $.props.artifactId, rootId })),
		PickedViewMode: ($, { mode }) => $.emit(ArtifactViewerV2Events.RequestedViewMode({ mode })),
		ClickedSearchButton: ($) => $.emit(ArtifactViewerV2Events.RequestedSearchToggle()),
		PickedVersionSource: ($, { id }) => $.emit(ArtifactViewerV2Events.PickedVersionSource({ id })),
		PickedVersionDestination: ($, { id }) => $.emit(ArtifactViewerV2Events.PickedVersionDestination({ id })),
		ClickedRetryVersions: ($) => $.emit(ArtifactViewerV2Events.RequestedVersionRetry()),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'last-nav-was-hotkey',
			zustandStream(useFocusStore, (state) => state.lastNavWasHotkey).pipe(
				Stream.map((value) => Msg.ChangedLastNavWasHotkey({ value })),
			),
		),
		Subscription.make(
			'active-outline',
			zustandStream(useActiveOutlineStore, (state) => state.activeHeadingId).pipe(
				Stream.map((headingId) => Msg.ChangedActiveOutline({ headingId })),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((userInfo) => Msg.ChangedUserInfo({ userInfo }))),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map((members) => Msg.ChangedIdentityMap({ identityMap: members.identityMap })),
			),
		),
		Subscription.make('persistence', persistenceStream()),
		// The READ port: raw artifact-scoped rows. The controller runs the projection internally.
		Subscription.make('comments', [props.artifactId], ([artifactId]) =>
			syncLiveQueryStream((q, { artifactCommentsCollection }) =>
				q
					.from({ comments: artifactCommentsCollection })
					.where(({ comments }) => eq(comments.artifact_id, artifactId)),
			).pipe(
				Stream.map((read) =>
					Msg.ChangedComments({
						// SAFETY: the query selects whole rows of the artifact comments collection, as React cast them.
						rows: (read.data ?? NO_ROWS) as ArtifactComment[],
						ready: read.isReady,
					}),
				),
			),
		),
		// `CommentRailOpenRequestApplier`: one frame after the request, open the rail and clear the request.
		model.commentDeepLink.railOpenRequested &&
			Subscription.make(
				'rail-open-request',
				Stream.fromEffect(
					Effect.callback<Message>((resume) => {
						const frame = requestAnimationFrame(() => resume(Effect.succeed(Msg.AppliedRailOpenRequest())))
						return Effect.sync(() => cancelAnimationFrame(frame))
					}),
				),
			),
	],
	view: (h, model) => {
		const props = h.props
		const actionsMenu = h.slots.actionsMenu
		const search = h.slots.search
		return ArtifactController(h, {
			// The view builds new ports each time and they hold closures: props equality must not hash them.
			props: {
				ports: Equal.byReferenceUnsafe(portsOf(props, model)),
				hotkeys: hotkeyStream satisfies ArtifactHotkeyStream,
			},
			onEmit: { ResolvedHeadingLinkNavigation: () => undefined },
			view: (controller) => frameOf(h, { props, model, controller, actionsMenu, search }),
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// The frame, drawn in the closure of the controller
// ---------------------------------------------------------------------------------------------------------------------

const frameOf = (h: H, input: FrameInput) => {
	const { props, model, controller } = input
	const { artifactId, viewMode } = props
	const renderedActive = viewMode === 'rendered'

	const shell = controller.viewerContainer(ArtifactViewerV2Shell(h)).children(
		// The coordinators draw nothing: the deep link applier and the requests the controller still has to hear.
		CommentDeepLinkRouteApplier(h, {
			props: {
				artifactId,
				ready: controller.deepLinkReady && model.commentsReady,
				viewMode,
				threads: controller.threads,
				resolvedThreads: controller.resolvedThreads,
			},
			onEmit: {
				RequestedViewMode: ({ mode }) => Msg.RequestedViewModeForDeepLink({ mode }),
				RequestedOpenCommentRail: () => queue(Request.RequestedOpenCommentRail()),
				RequestedRailReveal: (reveal) => Msg.RevealedRail(reveal),
				RequestedRailOpen: () => Msg.RequestedRailOpen(),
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
		// React's `externalEditorRef`.
		h.span
			.attr('hidden', '')
			.onMount(
				ReportEditor({ editor: controller.editor }).pipe(
					Mount.map(({ editor }) => Msg.CreatedViewerEditor({ editor })),
				),
			),
		headerOf(h, input),
		controller.sync(h.span.attr('hidden', '')),
		renderedBodyOf(h, input, renderedActive),
		viewMode === 'raw' ? rawBodyOf(h, input) : null,
		viewMode === 'diff' ? diffBodyOf(h, input) : null,
	)

	return ArtifactTargetHotkeyBoundary(h, {
		props: { active: renderedActive && controller.targetActive },
		slots: { children: shell },
	})
}

const headerOf = (h: H, input: FrameInput) => {
	const { props, actionsMenu } = input
	if (props.hideHeader) {
		return null
	}
	const { viewMode, fileName, versionDiff, content } = props
	const viewOptions = getArtifactViewerViewOptions(fileName, true).map((option) =>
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

// The rendered view stays drawn, hidden, while another view shows: the controller keeps its editor.
const renderedBodyOf = (h: H, input: FrameInput, renderedActive: boolean) => {
	const { props, model, controller, search } = input
	const { artifactId, fileName } = props
	const { persistence } = model
	const hasThreads = controller.threads.length > 0 || controller.resolvedThreads.length > 0
	const showRail = hasThreads && controller.commentRailOpen
	const outline = controller.outlineOpen
		? ArtifactOutline(h, {
				items: controller.outlineItems,
				activeItemId: model.activeOutlineId ?? controller.outlineItems[0]?.id ?? null,
				onItemClick: (item) => queue(Request.ClickedOutlineItem({ item })),
			})
		: undefined
	const rail = showRail
		? ArtifactCommentRail(h, {
				props: {
					artifactId,
					fileName,
					threads: controller.threads,
					resolvedThreads: controller.resolvedThreads,
					replyComposerRootId: controller.replyComposerRootId,
					submitReply: controller.submitReply,
					currentUserDisplayName: controller.currentUserDisplayName,
					currentUserAvatarUrl: controller.currentUserAvatarUrl,
					currentUserId: model.userInfo.userId,
					editComment: persistence.editComment,
					deleteComment: persistence.deleteComment,
					deepLinkReveal: model.commentDeepLink.railReveal,
				},
				onEmit: {
					RequestedActivateThread: ({ rootId, reveal }) =>
						queue(Request.RequestedActivateThread({ rootId, reveal })),
					HoveredThread: ({ rootId }) => queue(Request.RequestedHoverThread({ rootId })),
					RequestedOpenReplyComposer: ({ rootId }) => queue(Request.RequestedOpenReplyComposer({ rootId })),
					RequestedCloseReplyComposer: () => queue(Request.RequestedCloseReplyComposer()),
					RequestedResolveThread: ({ rootId }) => queue(Request.RequestedResolveThread({ rootId })),
					RequestedReopenThread: ({ rootId }) => queue(Request.RequestedReopenThread({ rootId })),
					AppliedDeepLinkReveal: () => Msg.ClearedRailReveal(),
					RequestedCopyThreadLink: ({ rootId }) => Msg.RequestedCopyThreadLink({ rootId }),
				},
				slots: {
					children: ArtifactBulkDelivery(h, {
						key: 'bulk-delivery',
						props: { artifactId, fileName, threads: controller.threads },
					}),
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
		hasThreads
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
				RequestedComposeBlock: ({ block }) => queue(Request.RequestedCompose({ block })),
				HoveredThread: ({ rootId }) => queue(Request.RequestedHoverThread({ rootId })),
			},
			slots: {
				document: MarkdownViewerV2(h, {
					editor: controller.editor,
					onFoldToggle: (headingId) => queue(Request.ToggledFold({ headingId })),
					showFocusHotkeys: controller.showFocusHotkeys,
				}),
			},
		}),
	)

	// The rail's scroll holder: this wrapper, which holds the rail (the controller only queries it for a thread's card).
	return controller
		.rail(h.div.class('flex min-h-0 flex-1'))
		.attr('hidden', renderedActive ? undefined : '')
		.attr('aria-hidden', String(!renderedActive))
		.children(
			ArtifactViewerWorkspace(h, {
				key: 'rendered-workspace',
				props: { hasOutline: controller.outlineOpen, hasRail: showRail },
				onEmit: { Settled: () => undefined },
				slots: { outline, document, rail },
			}),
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
				currentUserDisplayName: controller.currentUserDisplayName,
				currentUserAvatarUrl: controller.currentUserAvatarUrl,
				onCloseComposer: () => queue(Request.RequestedCloseComposer()),
				onDismissTarget: () => queue(Request.RequestedDismissComposer()),
				onSubmitVerdict: (kind) => queue(Request.RequestedVerdict({ kind })),
			}),
		)
}

const rawBodyOf = (h: H, input: FrameInput) => {
	const { props, search } = input
	return ArtifactViewerWorkspace(h, {
		key: 'raw-workspace',
		props: { hasOutline: false, hasRail: false },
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

const diffBodyOf = (h: H, input: FrameInput) => {
	const { versionDiff } = input.props
	return ArtifactViewerWorkspace(h, {
		key: 'diff-workspace',
		props: { hasOutline: false, hasRail: false },
		onEmit: { Settled: () => undefined },
		slots: {
			document: h.div.class('@container flex h-full min-h-0 flex-col').children(
				versionDiff
					? h.div.class('flex min-h-10 shrink-0 items-center px-3 py-2').children(
							ArtifactVersionSelectors(h, {
								model: versionDiff,
								showLineCounts: true,
								onSourceChange: (id) => Msg.PickedVersionSource({ id }),
								onDestinationChange: (id) => Msg.PickedVersionDestination({ id }),
							}),
						)
					: null,
				ArtifactDocument(h).children(VersionDiffView(h, versionDiff)),
			),
		},
	})
}

// ---------------------------------------------------------------------------------------------------------------------
// The exported viewer: keyed by artifact and content, so a change of either starts all of the state over
// ---------------------------------------------------------------------------------------------------------------------

const ArtifactViewerV2RootMessage = UiSchema.TaggedEnum({ ForwardedEvent: { event: opaque<ViewerEvent>() } })

/**
 * Riptide Cloud wired leaf for Artifact Viewer V2. Builds the controller ports from Cloud's I/O (cloud API client, Electric sync, org
 * members, hotkey scopes, focus store) and draws the shared shells over the controller's view-model.
 *
 * Keyed by artifact and content so outline, active heading, keyboard focus, folding, comment activation and editor state reset when the
 * artifact changes.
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
			key: `${h.props.artifactId}:${h.props.content}`,
			props: h.props,
			onEmit: (event) => ArtifactViewerV2RootMessage.ForwardedEvent({ event }),
			slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
		}),
})
