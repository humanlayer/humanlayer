import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { ArtifactPresentationHandle, Editor } from '@humanlayer/ui/artifact-viewer-v2'
import { NEW_COMMENT_KEY, type CommentThreadGroup } from '@humanlayer/ui/components/artifact-comment-panel.ui'
import {
	ArtifactCommentPanel,
	ArtifactCommentPanelView,
	CommentPanelFocusRequest,
	commentThreads,
} from '@humanlayer/ui/components/artifact-comment-panel.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import type { UserInfo } from '@humanlayer/ui/components/comment-thread.ui'
import { PendingCommentAnchorSchema } from '@humanlayer/ui/components/new-comment-form.ui'
import {
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { partitionCommentRowsByRootFormat } from '@humanlayer/ui/lib/artifact-comment-format'
import { type GetMarkdownContextForComment, getCommentColorForUser } from '@humanlayer/ui/lib/comment-utils'
import { type MatchableBlock, matchCommentToBlock } from '@humanlayer/ui/markdown-viewer/comment-matching'
import {
	type BlockClickInfo,
	type CommentBlockHoverInfo,
	type CommentClickInfo,
	setPendingHighlightBlock,
} from '@humanlayer/ui/markdown-viewer/CommentGutter'
import type { GutterItemInfo } from '@humanlayer/ui/markdown-viewer/CommentGutterOverlay.ui'
import type { CommentData } from '@humanlayer/ui/markdown-viewer/MarkdownViewer.ui'
import type { ArtifactSearchCurrentMatch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import { eq } from '@tanstack/db'
import type { JSONContent } from '@tiptap/core'
import { Effect, Fiber, Queue, Schema, Stream } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'

import { riptideLanguageRenderersUi } from '@/components/markdown-viewer/MarkdownViewerWithTaskArtifact.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useHoverCardStore } from '@/hooks/stores/hoverCardStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { reportSentryErrorBoundary, sentryErrorBoundaryFallback } from '@/integrations/sentry/SentryErrorBoundary.ui'
import type { WiredArtifactViewerMode } from '@/lib/artifact-viewer-mode'

import type { ArtifactReview } from './artifact-viewer-v2/ArtifactViewerV2.ui'
import { ArtifactViewerV2, ArtifactViewerV2Events } from './artifact-viewer-v2/ArtifactViewerV2.ui'
import type { ArtifactVersionsState } from './artifact-viewer-v2/useArtifactVersions.ui'
import { syncedArtifactReviewStream } from './artifact-viewer-v2/useSyncedArtifactReview.ui'
import { WiredCommentThread } from './WiredCommentThread.ui'
import { WiredNewCommentForm } from './WiredNewCommentForm.ui'

// The port of `WiredArtifactViewer`, the wired Markdown review boundary: the review viewer (`ArtifactViewerV2`) or, for the legacy
// viewer, `ArtifactViewer` with its comment panel (fullscreen) or hover thread and floating form (sidebar).
//
//   WiredArtifactViewer(h, {
//     props: { artifactId, taskId, resourceOwnerUserId, mode, displayMode, content, fileName?, ..., shouldIgnoreMouseEvent, versionDiff? },
//     onEmit: { RequestedViewMode: ({ mode }) => msg, RequestedSearchToggle, RequestedExpand, RequestedCollapse, RequestedClose,
//               RequestedFullscreen, CreatedEditor: ({ editor }) => msg, RegisteredPresentationHandle: ({ handle }) => msg,
//               PickedVersionSource: ({ id }) => msg, PickedVersionDestination: ({ id }) => msg, RequestedVersionRetry,
//               FinishedCommentScroll },
//     slots: { actionsMenu?, search? },
//   })
//
// What React took as callbacks, refs and children:
//   - `onTabValueChange` is `RequestedViewMode`; `onExpand`, `onCollapse`, `onClose` and `onFullscreen` are the four requests, and the
//     header draws each button only when its `canExpand`, `canCollapse`, `canClose` or `canFullscreen` prop is true (legacy viewer only).
//   - `onSearchToggleRequest` is `RequestedSearchToggle` plus `canToggleSearch: true`; `children` is the `search` slot plus `hasSearchBar: true`;
//     `actionsMenu` is the `actionsMenu` slot; `structuredSearchRef` is `structuredSearch: { query, activeIndex }` (legacy viewer only).
//   - `editorRef` is `CreatedEditor`, sent each time the viewer has a new editor (React cleared the ref when the viewer went away, which no
//     event can say). `presentationHandleRef` is `RegisteredPresentationHandle` (review viewer only).
//   - `versionDiff` is the state `artifactVersionsStream` reports; its pickers and retry button are the three version events.
//   - `onScrollComplete` is `FinishedCommentScroll`; `shouldIgnoreMouseEvent` is passed as the function itself.
// Deviations: the hover card cannot stop the propagation of its mouse and pointer events (a kit gap), `customLanguageRenderers` is not a prop
// (React's wired viewer always used `riptideLanguageRenderers`), and React's `lastBlockAnchorRef` (written, never read) is not kept.

const DisplayModeSchema = Schema.Literals(['sidebar', 'fullscreen'])

const SearchCurrentMatchSchema = opaque<ArtifactSearchCurrentMatch | null>()

// What the viewer shows and asks, the same for the review viewer and the legacy one.
const ViewerFields = {
	content: Schema.String,
	fileName: Schema.optional(Schema.String),
	/** Pre-signed URL for S3-stored artifacts (images, PDFs). */
	imageUrl: Schema.optional(Schema.NullOr(Schema.String)),
	htmlSrcDoc: Schema.optional(Schema.NullOr(Schema.String)),
	iframeRenderKey: Schema.optional(opaque<string | number | bigint>()),
	storageType: Schema.optional(Schema.String),
	/** React's `className`. */
	class: Schema.optional(Schema.String),
	defaultView: Schema.optional(opaque<ArtifactViewMode>()),
	/** Controlled mode: the current tab. */
	tabValue: Schema.optional(opaque<ArtifactViewMode>()),
	showResizeHotkeys: Schema.optional(Schema.Boolean),
	stickyHeader: Schema.optional(Schema.Boolean),
	/** React's `onExpand !== undefined`. */
	canExpand: Schema.optional(Schema.Boolean),
	/** React's `onCollapse !== undefined`. */
	canCollapse: Schema.optional(Schema.Boolean),
	noBorder: Schema.optional(Schema.Boolean),
	/** React's `onClose !== undefined`. */
	canClose: Schema.optional(Schema.Boolean),
	showHotkeyHints: Schema.optional(Schema.Boolean),
	/** React's `onFullscreen !== undefined`. */
	canFullscreen: Schema.optional(Schema.Boolean),
	isFullscreen: Schema.optional(Schema.Boolean),
	hideHeader: Schema.optional(Schema.Boolean),
	hideCommentGutter: Schema.optional(Schema.Boolean),
	compactCommentGutter: Schema.optional(Schema.Boolean),
	searchEnabled: Schema.optional(Schema.Boolean),
	/** React's `onSearchToggleRequest !== undefined`. */
	canToggleSearch: Schema.optional(Schema.Boolean),
	/** React's `children` were truthy: the `search` slot is drawn only then. */
	hasSearchBar: Schema.optional(Schema.Boolean),
	searchQuery: Schema.optional(Schema.String),
	searchCurrentMatch: Schema.optional(SearchCurrentMatchSchema),
	showDownloadButton: Schema.optional(Schema.Boolean),
	/** React's `structuredSearchRef` handle: the query and active match of the rendered JSON tree. */
	structuredSearch: Schema.optional(Schema.Struct({ query: Schema.String, activeIndex: Schema.Number })),
}

export const WiredArtifactViewerProps = Schema.Struct({
	...ViewerFields,
	artifactId: Schema.String,
	taskId: Schema.String,
	resourceOwnerUserId: Schema.String,
	mode: opaque<WiredArtifactViewerMode>(),
	displayMode: DisplayModeSchema,
	/** When set, scroll the artifact viewer to highlight this comment after render. */
	pendingScrollCommentId: Schema.optional(Schema.NullOr(Schema.String)),
	/** True while a recent programmatic scroll is suppressing mouse-driven hover events. */
	shouldIgnoreMouseEvent: opaque<() => boolean>(),
	versionDiff: Schema.optional(opaque<ArtifactVersionsState>()),
})
type Props = typeof WiredArtifactViewerProps.Type

export const WiredArtifactViewerEvents = UiSchema.TaggedEnum({
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggle: {},
	RequestedExpand: {},
	RequestedCollapse: {},
	RequestedClose: {},
	RequestedFullscreen: {},
	CreatedEditor: { editor: opaque<Editor>() },
	RegisteredPresentationHandle: { handle: opaque<ArtifactPresentationHandle>() },
	PickedVersionSource: { id: Schema.String },
	PickedVersionDestination: { id: Schema.String },
	RequestedVersionRetry: {},
	// `onScrollComplete`: the comment was scrolled to, or was not found after the last attempt.
	FinishedCommentScroll: {},
})
type WiredEvent = typeof WiredArtifactViewerEvents.Type

const Events = WiredArtifactViewerEvents

// ---------------------------------------------------------------------------------------------------------------------
// The review viewer
// ---------------------------------------------------------------------------------------------------------------------

type ViewerV2Event = typeof ArtifactViewerV2Events.Type

const forwardViewerV2Event = (event: ViewerV2Event): WiredEvent =>
	ArtifactViewerV2Events.match(event, {
		RequestedViewMode: ({ mode }): WiredEvent => Events.RequestedViewMode({ mode }),
		RequestedSearchToggle: (): WiredEvent => Events.RequestedSearchToggle(),
		CreatedEditor: ({ editor }): WiredEvent => Events.CreatedEditor({ editor }),
		RegisteredPresentationHandle: ({ handle }): WiredEvent => Events.RegisteredPresentationHandle({ handle }),
		PickedVersionSource: ({ id }): WiredEvent => Events.PickedVersionSource({ id }),
		PickedVersionDestination: ({ id }): WiredEvent => Events.PickedVersionDestination({ id }),
		RequestedVersionRetry: (): WiredEvent => Events.RequestedVersionRetry(),
	})

const ReviewMessage = UiSchema.TaggedEnum({
	ChangedReview: { review: opaque<ArtifactReview>() },
	ForwardedViewerEvent: { event: opaque<ViewerV2Event>() },
})

// `WiredReviewArtifactViewer`: `useSyncedArtifactReview` feeding `ArtifactViewerV2`.
const WiredReviewArtifactViewer = Html.component({
	name: 'WiredReviewArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({ review: Schema.NullOr(opaque<ArtifactReview>()) }),
	message: ReviewMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({ review: null }),
	update: {
		ChangedReview: ($, { review }) => $.evolve({ review }),
		ForwardedViewerEvent: ($, { event }) => $.emit(forwardViewerV2Event(event)),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'review',
			[props.artifactId, props.taskId, props.resourceOwnerUserId],
			([artifactId, taskId, resourceOwnerUserId]) =>
				syncedArtifactReviewStream({ artifactId, taskId, resourceOwnerUserId }).pipe(
					Stream.map((review) => ReviewMessage.ChangedReview({ review })),
				),
		),
	],
	view: (h, model) => {
		const props = h.props
		return ArtifactViewerV2(h, {
			props: {
				artifactId: props.artifactId,
				review: model.review,
				content: props.content,
				fileName: props.fileName ?? 'artifact.md',
				displayMode: props.displayMode,
				viewMode: props.tabValue ?? props.defaultView ?? 'rendered',
				searchQuery: props.searchQuery,
				searchCurrentMatch: props.searchCurrentMatch,
				searchEnabled: props.searchEnabled,
				showSearchButton: props.canToggleSearch,
				hideHeader: props.hideHeader,
				hasSearchBar: props.hasSearchBar,
				versionDiff: props.versionDiff,
			},
			onEmit: (event) => ReviewMessage.ForwardedViewerEvent({ event }),
			slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// The legacy viewer's content: `ArtifactViewer`, inside the error boundary
// ---------------------------------------------------------------------------------------------------------------------

const PaneEvents = UiSchema.TaggedEnum({
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggle: {},
	RequestedExpand: {},
	RequestedCollapse: {},
	RequestedClose: {},
	RequestedFullscreen: {},
	CreatedEditor: { editor: opaque<Editor>() },
	ClickedComment: { info: opaque<CommentClickInfo>() },
	ClickedBlock: { info: opaque<BlockClickInfo>() },
	ChangedGutterItemHover: { info: Schema.NullOr(opaque<GutterItemInfo>()) },
	ClickedGutterItem: { info: opaque<GutterItemInfo>() },
	ChangedCommentBlockHover: { info: Schema.NullOr(opaque<CommentBlockHoverInfo>()) },
})
type PaneEvent = typeof PaneEvents.Type

const PaneMessage = UiSchema.TaggedEnum({ ForwardedPaneEvent: { event: opaque<PaneEvent>() } })

const forwardPane = (event: PaneEvent) => PaneMessage.ForwardedPaneEvent({ event })

// The `ArtifactViewer` of the legacy viewer. A component of its own so that a failing child shows the boundary's fallback.
const WiredArtifactViewerPane = Html.component({
	name: 'WiredArtifactViewerPane',
	props: Schema.Struct({
		...ViewerFields,
		// React's `key={`${artifactId}-${tabValue ?? 'rendered'}`}`: a different one mounts the viewer fresh.
		viewerKey: Schema.String,
		comments: opaque<CommentData[]>(),
		// React passed `onGutterItemClick` in fullscreen only.
		gutterClickEnabled: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: PaneMessage,
	events: PaneEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ForwardedPaneEvent: ($, { event }) => $.emit(event),
	},
	view: (h) => {
		const props = h.props
		return ArtifactViewer(h, {
			key: props.viewerKey,
			content: props.content,
			fileName: props.fileName,
			imageUrl: props.imageUrl,
			htmlSrcDoc: props.htmlSrcDoc,
			iframeRenderKey: props.iframeRenderKey,
			storageType: props.storageType,
			class: props.class,
			defaultView: props.defaultView,
			tabValue: props.tabValue,
			onTabValueChange: (mode) => forwardPane(PaneEvents.RequestedViewMode({ mode })),
			showResizeHotkeys: props.showResizeHotkeys,
			stickyHeader: props.stickyHeader,
			onExpand: props.canExpand === true ? forwardPane(PaneEvents.RequestedExpand()) : undefined,
			onCollapse: props.canCollapse === true ? forwardPane(PaneEvents.RequestedCollapse()) : undefined,
			noBorder: props.noBorder,
			onClose: props.canClose === true ? forwardPane(PaneEvents.RequestedClose()) : undefined,
			actionsMenu: h.slots.actionsMenu,
			showHotkeyHints: props.showHotkeyHints,
			onFullscreen: props.canFullscreen === true ? forwardPane(PaneEvents.RequestedFullscreen()) : undefined,
			isFullscreen: props.isFullscreen,
			hideHeader: props.hideHeader,
			comments: props.comments,
			onCommentClick: (info) => forwardPane(PaneEvents.ClickedComment({ info })),
			onBlockClick: (info) => forwardPane(PaneEvents.ClickedBlock({ info })),
			onGutterItemHover: (info) => forwardPane(PaneEvents.ChangedGutterItemHover({ info })),
			onGutterItemClick: props.gutterClickEnabled
				? (info) => forwardPane(PaneEvents.ClickedGutterItem({ info }))
				: undefined,
			onCommentBlockHover: (info) => forwardPane(PaneEvents.ChangedCommentBlockHover({ info })),
			onEditorCreated: (editor) => forwardPane(PaneEvents.CreatedEditor({ editor })),
			hideCommentGutter: props.hideCommentGutter,
			compactCommentGutter: props.compactCommentGutter,
			customLanguageRenderers: riptideLanguageRenderersUi,
			children: props.hasSearchBar === true ? h.slots.search : undefined,
			searchEnabled: props.searchEnabled,
			onSearchToggleRequest:
				props.canToggleSearch === true ? forwardPane(PaneEvents.RequestedSearchToggle()) : undefined,
			searchQuery: props.searchQuery,
			searchCurrentMatch: props.searchCurrentMatch ?? undefined,
			showDownloadButton: props.showDownloadButton,
			structuredSearchQuery: props.structuredSearch?.query,
			structuredSearchActiveIndex: props.structuredSearch?.activeIndex,
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// What the hooks of the legacy viewer derived
// ---------------------------------------------------------------------------------------------------------------------

const EMPTY_COMMENTS: ReadonlyArray<ArtifactComment> = []
const NO_LOOKUP: ReadonlyMap<string, UserInfo> = new Map()
const NO_MATCHES: ReadonlyMap<string, number> = new Map()
const NO_POSITIONS: ReadonlyMap<number, number> = new Map()

interface PanelThread {
	readonly thread: CommentThreadGroup
	readonly isOutdated: boolean
}

const Rect = Schema.Struct({ top: Schema.Number, bottom: Schema.Number, left: Schema.Number, right: Schema.Number })
type Rect = typeof Rect.Type

const rectOf = (rect: DOMRect): Rect => ({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })

const NewCommentY = Schema.Struct({ forTop: Schema.Number, y: Schema.Number })

// `userLookup`.
const userLookupOf = (membersMap: OrgMembersState['membersMap']) => {
	const lookup = new Map<string, UserInfo>()
	for (const [id, member] of membersMap) {
		lookup.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
			avatarUrl: member.profilePictureUrl,
		})
	}
	return lookup
}

const sameLookup = (a: ReadonlyMap<string, UserInfo>, b: ReadonlyMap<string, UserInfo>) => {
	if (a.size !== b.size) {
		return false
	}
	for (const [id, user] of a) {
		const other = b.get(id)
		if (other === undefined || other.displayName !== user.displayName || other.avatarUrl !== user.avatarUrl) {
			return false
		}
	}
	return true
}

const sameMap = <K, V>(a: ReadonlyMap<K, V>, b: ReadonlyMap<K, V>) => {
	if (a.size !== b.size) {
		return false
	}
	for (const [key, value] of a) {
		if (!b.has(key) || b.get(key) !== value) {
			return false
		}
	}
	return true
}

// The comments the MarkdownViewer highlights: `commentData`.
const commentDataOf = (
	allComments: ReadonlyArray<ArtifactComment>,
	userLookup: ReadonlyMap<string, UserInfo>,
): CommentData[] =>
	allComments
		.filter((c) => !c.is_deleted && !c.is_resolved && c.commented_upon_block_text != null)
		.map((c) => {
			const user = userLookup.get(c.created_by_user_id)
			const replyAuthorIds = allComments
				.filter((r) => !r.is_deleted && r.reply_to_comment_id === c.id)
				.map((r) => r.created_by_user_id)
			const uniqueIds = [...new Set([c.created_by_user_id, ...replyAuthorIds])]
			const participants = uniqueIds.map((uid) => {
				const u = userLookup.get(uid)
				return { name: u?.displayName ?? 'Unknown', avatarUrl: u?.avatarUrl ?? '' }
			})
			return {
				commentId: c.id,
				authorName: user?.displayName ?? 'Unknown',
				authorAvatarUrl: user?.avatarUrl ?? '',
				participants,
				color: getCommentColorForUser(c.created_by_user_id),
				commentedUponBlockText: c.commented_upon_block_text ?? '',
				previousBlockText: c.previous_block_text,
				nextBlockText: c.next_block_text,
			}
		})

// `panelThreads`.
const panelThreadsOf = (
	allComments: ReadonlyArray<ArtifactComment>,
	computedLineNumbers: ReadonlyMap<string, number>,
): ReadonlyArray<PanelThread> => {
	const { inlineThreadsFlat, generalThreads } = commentThreads(allComments, computedLineNumbers)
	return [
		...inlineThreadsFlat.map((thread) => ({ thread, isOutdated: false })),
		...generalThreads
			.filter((thread) => thread.root.commented_upon_block_text != null)
			.map((thread) => ({ thread, isOutdated: true })),
	]
}

// `activeThread`: the hover thread of the gutter avatars.
const activeThreadOf = (
	activeGutterInfo: GutterItemInfo | null,
	allComments: ReadonlyArray<ArtifactComment>,
): CommentThreadGroup | null => {
	if (!activeGutterInfo) {
		return null
	}
	const idSet = new Set(activeGutterInfo.comments.map((c) => c.commentId))
	const root = allComments.find((c) => !c.is_deleted && idSet.has(c.id) && !c.reply_to_comment_id)
	if (root === undefined) {
		return null
	}
	const replies = allComments.filter((c) => !c.is_deleted && c.reply_to_comment_id === root.id)
	return { root, replies }
}

// `getMarkdownContextForComment`: resolves the markdown of a comment's block context, lazily (on "Copy for LLM").
const markdownContextOf = (
	editor: Editor | null,
	allComments: ReadonlyArray<ArtifactComment>,
	commentId: string,
): ReturnType<GetMarkdownContextForComment> => {
	if (!editor || editor.isDestroyed || !editor.view) {
		return null
	}
	const markdownManager = editor.markdown
	if (!markdownManager) {
		return null
	}

	const comment = allComments.find((c) => c.id === commentId)
	if (!comment?.commented_upon_block_text) {
		return null
	}

	const blocks: { text: string; json: JSONContent }[] = []
	editor.state.doc.descendants((node) => {
		if (!node.isTextblock) {
			return
		}
		// SAFETY: a ProseMirror node's JSON is the tiptap JSON of that node.
		blocks.push({ text: node.textContent, json: node.toJSON() as JSONContent })
	})

	// Find matched block using context scoring (same as applyComments)
	let bestIdx = -1
	let bestScore = 0
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i]
		if (block === undefined) {
			continue
		}
		if (block.text !== comment.commented_upon_block_text) {
			continue
		}
		let score = 1
		const prevText = i > 0 ? (blocks[i - 1]?.text ?? null) : null
		if (comment.previous_block_text === prevText) {
			score += 2
		} else if (comment.previous_block_text === null && prevText === null) {
			score += 2
		}
		const nextText = i < blocks.length - 1 ? (blocks[i + 1]?.text ?? null) : null
		if (comment.next_block_text === nextText) {
			score += 2
		} else if (comment.next_block_text === null && nextText === null) {
			score += 2
		}
		if (score > bestScore) {
			bestScore = score
			bestIdx = i
		}
	}

	if (bestIdx === -1) {
		return null
	}

	const serializeBlock = (idx: number): string | null => {
		if (idx < 0 || idx >= blocks.length) {
			return null
		}
		const block = blocks[idx]
		if (block === undefined) {
			return null
		}
		try {
			return markdownManager.serialize(block.json)
		} catch {
			return null
		}
	}

	return {
		previousMarkdown: serializeBlock(bestIdx - 1),
		currentMarkdown: serializeBlock(bestIdx),
		nextMarkdown: serializeBlock(bestIdx + 1),
	}
}

const FocusTarget = CommentPanelFocusRequest.fields.target

// `focusCommentThread`: the request for the comment panel, the comment's thread or else the thread of the line.
const focusRequestOf = (
	nonce: number,
	commentIds: ReadonlyArray<string>,
	fallbackLineNumber: number,
): CommentPanelFocusRequest => {
	const options = { scroll: true, highlight: true, focusEditor: true }
	const primaryCommentId = commentIds[0]
	if (primaryCommentId) {
		return { nonce, target: FocusTarget.Comment({ commentId: primaryCommentId }), options }
	}
	return { nonce, target: FocusTarget.Thread({ lineNumber: fallbackLineNumber }), options }
}

// ---------------------------------------------------------------------------------------------------------------------
// Mounts: what the legacy viewer needed from its DOM
// ---------------------------------------------------------------------------------------------------------------------

const ContainerArgs = {
	displayMode: DisplayModeSchema,
	// React's effect depended on `viewerProps.tabValue`.
	tabKey: Schema.String,
	comments: opaque<ReadonlyArray<ArtifactComment>>(),
	editor: Schema.NullOr(opaque<Editor>()),
	pendingScrollCommentId: Schema.NullOr(Schema.String),
	// The top of the selection (viewport coordinates), for the fullscreen new-comment form's position.
	anchorTop: Schema.NullOr(Schema.Number),
}
type ContainerArgs = Schema.Struct.Type<typeof ContainerArgs>

type ContainerSignal =
	| {
			readonly kind: 'Matched'
			readonly linePositions: Map<number, number>
			readonly computedLineNumbers: Map<string, number>
	  }
	| { readonly kind: 'MeasuredNewCommentY'; readonly forTop: number; readonly y: number }
	| { readonly kind: 'ClickedChrome' }
	| { readonly kind: 'FinishedScroll' }

const SCROLL_START_DELAY = '300 millis'
const SCROLL_RETRY_DELAY = '100 millis'
const SCROLL_MAX_ATTEMPTS = 10

// The element a comment is shown on: its highlight in the container, or the block the editor's text matches.
const findCommentTargetElement = (
	container: HTMLElement,
	editor: Editor | null,
	comments: ReadonlyArray<ArtifactComment>,
	targetCommentId: string,
): HTMLElement | null => {
	const highlightedComment = container.querySelector<HTMLElement>(
		`[data-comment-id="${CSS.escape(targetCommentId)}"]`,
	)
	if (highlightedComment) {
		return highlightedComment
	}

	const comment = comments.find((c) => c.id === targetCommentId)
	if (!comment?.commented_upon_block_text || !editor || editor.isDestroyed || !editor.view) {
		return null
	}

	const blocks: MatchableBlock[] = []
	editor.state.doc.descendants((node, pos) => {
		if (!node.isTextblock) {
			return
		}
		blocks.push({ pos, text: node.textContent, nodeType: node.type.name, nodeSize: node.nodeSize })
	})

	const bestIdx = matchCommentToBlock(blocks, {
		commentedUponBlockText: comment.commented_upon_block_text,
		previousBlockText: comment.previous_block_text,
		nextBlockText: comment.next_block_text,
	})

	if (bestIdx === -1) {
		return null
	}
	const bestBlock = blocks[bestIdx]
	if (bestBlock === undefined) {
		return null
	}
	// SAFETY: the block is a textblock of the document, and ProseMirror draws a textblock as an element.
	return editor.view.nodeDOM(bestBlock.pos) as HTMLElement | null
}

// One mount does all the artifact container needs from its DOM (an element takes one): matching the comments to the editor's blocks (and, in
// fullscreen, their Y positions), scrolling to a comment, the click that clears the comment panel's focus and the new-comment form's position.
const TrackArtifactContainer = Mount.makeStream(
	'TrackArtifactContainer',
	{ args: ContainerArgs },
	(node: HTMLElement, initial, changes) =>
		Stream.callback<ContainerSignal>(
			Effect.fnUntraced(function* (queue) {
				const offer = (signal: ContainerSignal) => {
					Queue.offerUnsafe(queue, signal)
				}
				let args: ContainerArgs = initial

				const onClick = (event: MouseEvent) => {
					if (args.displayMode !== 'fullscreen') {
						return
					}
					const target = event.target
					if (!(target instanceof Element)) {
						return
					}
					if (target.closest('.comment-gutter-item')) {
						return
					}
					if (target.closest('.has-comments')) {
						return
					}
					const tiptapRoot = target.closest('.tiptap')
					if (tiptapRoot && target !== tiptapRoot) {
						return
					}
					offer({ kind: 'ClickedChrome' })
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('click', onClick)),
					() => Effect.sync(() => node.removeEventListener('click', onClick)),
				)

				// Block matching: which comments have matches in the doc (all display modes). Y positions are for the fullscreen panel only.
				let stopMatching: (() => void) | null = null
				const startMatching = (next: ContainerArgs) => {
					stopMatching?.()
					stopMatching = null
					const editor = next.editor
					if (!editor || editor.isDestroyed || !editor.view) {
						return
					}

					const computeMatches = () => {
						const newPositions = new Map<number, number>()
						const newComputedLineNumbers = new Map<string, number>()

						const doc = editor.state.doc

						// This site keeps `pos: pos + 1` and a 1-based `idx` as its downstream position basis (coordsAtPos / line number);
						// the shared matcher only needs `text` + context for matching.
						const blocks: MatchableBlock[] = []
						const idxByBlock: number[] = []
						let blockIdx = 0
						doc.descendants((child, pos) => {
							if (!child.isTextblock) {
								return
							}
							blockIdx++
							blocks.push({
								pos: pos + 1,
								text: child.textContent,
								nodeType: child.type.name,
								nodeSize: child.nodeSize,
							})
							idxByBlock.push(blockIdx)
						})

						for (const comment of next.comments) {
							if (comment.is_deleted || !comment.commented_upon_block_text) {
								continue
							}

							const bestBlockIdx = matchCommentToBlock(blocks, {
								commentedUponBlockText: comment.commented_upon_block_text,
								previousBlockText: comment.previous_block_text,
								nextBlockText: comment.next_block_text,
							})

							if (bestBlockIdx === -1) {
								continue
							}

							const best = blocks[bestBlockIdx]
							const effectiveLineNumber = idxByBlock[bestBlockIdx]
							if (best === undefined || effectiveLineNumber === undefined) {
								continue
							}

							newComputedLineNumbers.set(comment.id, effectiveLineNumber)

							if (next.displayMode === 'fullscreen') {
								try {
									const coords = editor.view.coordsAtPos(best.pos)
									const containerRect = node.getBoundingClientRect()
									newPositions.set(
										effectiveLineNumber,
										coords.top - containerRect.top + node.scrollTop,
									)
								} catch {
									// Position might be invalid
								}
							}
						}

						offer({
							kind: 'Matched',
							linePositions: newPositions,
							computedLineNumbers: newComputedLineNumbers,
						})
					}

					computeMatches()

					// Also recompute on editor transactions (content changes) and resize
					const onUpdate = () => {
						requestAnimationFrame(computeMatches)
					}
					editor.on('transaction', onUpdate)

					const observer = new ResizeObserver(onUpdate)
					observer.observe(node)

					stopMatching = () => {
						editor.off('transaction', onUpdate)
						observer.disconnect()
					}
				}
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						stopMatching?.()
					}),
				)

				const measureAnchor = (next: ContainerArgs) => {
					if (next.displayMode !== 'fullscreen' || next.anchorTop === null) {
						return
					}
					const containerRect = node.getBoundingClientRect()
					offer({
						kind: 'MeasuredNewCommentY',
						forTop: next.anchorTop,
						y: next.anchorTop - containerRect.top + node.scrollTop,
					})
				}

				// Scroll to a specific comment by DOM query when `pendingScrollCommentId` is set, after the editor rendered the comment marks.
				const scrollToComment = (next: ContainerArgs, pendingId: string) =>
					Effect.gen(function* () {
						// The pending id might be a reply: scroll to its root.
						let targetCommentId = pendingId
						const replyComment = next.comments.find((c) => c.id === pendingId && c.reply_to_comment_id)
						if (replyComment?.reply_to_comment_id) {
							targetCommentId = replyComment.reply_to_comment_id
						}

						yield* Effect.sleep(SCROLL_START_DELAY)
						let attempts = 0
						while (true) {
							const el = findCommentTargetElement(node, next.editor, next.comments, targetCommentId)
							if (el) {
								el.scrollIntoView({ behavior: 'smooth', block: 'center' })
								offer({ kind: 'FinishedScroll' })
								return
							}
							attempts += 1
							if (attempts >= SCROLL_MAX_ATTEMPTS) {
								offer({ kind: 'FinishedScroll' })
								return
							}
							yield* Effect.sleep(SCROLL_RETRY_DELAY)
						}
					})

				let scrollFiber: Fiber.Fiber<void> | null = null
				let started = false
				yield* Stream.runForEach(changes, (next) =>
					Effect.gen(function* () {
						const previous = args
						args = next
						const matchingChanged =
							!started ||
							previous.comments !== next.comments ||
							previous.displayMode !== next.displayMode ||
							previous.tabKey !== next.tabKey ||
							previous.editor !== next.editor
						const scrollChanged =
							!started ||
							previous.comments !== next.comments ||
							previous.pendingScrollCommentId !== next.pendingScrollCommentId
						const anchorChanged =
							!started ||
							previous.anchorTop !== next.anchorTop ||
							previous.displayMode !== next.displayMode
						started = true
						if (matchingChanged) {
							startMatching(next)
						}
						if (anchorChanged) {
							measureAnchor(next)
						}
						if (scrollChanged) {
							if (scrollFiber !== null) {
								yield* Fiber.interrupt(scrollFiber)
								scrollFiber = null
							}
							if (next.pendingScrollCommentId !== null) {
								scrollFiber = yield* Effect.forkScoped(
									scrollToComment(next, next.pendingScrollCommentId),
								)
							}
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// `useMountEffect`'s ResizeObserver on the comment panel's container: its visible height.
const TrackCommentPanelHeight = Mount.makeStream('TrackCommentPanelHeight', {}, (node: HTMLElement) =>
	Stream.callback<number>(
		Effect.fnUntraced(function* (queue) {
			const observer = yield* Effect.acquireRelease(
				Effect.sync(
					() =>
						new ResizeObserver((entries) => {
							const entry = entries[0]
							if (entry === undefined) {
								return
							}
							Queue.offerUnsafe(queue, entry.contentRect.height)
						}),
				),
				(resizeObserver) => Effect.sync(() => resizeObserver.disconnect()),
			)
			observer.observe(node)
		}),
	),
)

// ---------------------------------------------------------------------------------------------------------------------
// The legacy viewer
// ---------------------------------------------------------------------------------------------------------------------

const LegacyMessage = UiSchema.TaggedEnum({
	// Facts the stores, the sync engine and the mounts report.
	ChangedRawComments: { comments: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedActiveGutterInfo: { info: Schema.NullOr(opaque<GutterItemInfo>()) },
	ChangedDiffFullscreenOpen: { open: Schema.Boolean },
	MatchedBlocks: {
		linePositions: opaque<ReadonlyMap<number, number>>(),
		computedLineNumbers: opaque<ReadonlyMap<string, number>>(),
	},
	MeasuredNewCommentY: { forTop: Schema.Number, y: Schema.Number },
	MeasuredCommentPanelHeight: { height: Schema.Number },
	ClickedArtifactChrome: {},
	FinishedScrollToComment: {},
	ElapsedHoverDelay: { commentIds: Schema.Array(Schema.String) },
	// What the viewer pane reports.
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggleFromPane: {},
	RequestedExpandFromPane: {},
	RequestedCollapseFromPane: {},
	RequestedCloseFromPane: {},
	RequestedFullscreenFromPane: {},
	CreatedPaneEditor: { editor: opaque<Editor>() },
	ClickedPaneComment: { info: opaque<CommentClickInfo>() },
	ClickedPaneBlock: { info: opaque<BlockClickInfo>() },
	ChangedPaneGutterItemHover: { info: Schema.NullOr(opaque<GutterItemInfo>()) },
	ClickedPaneGutterItem: { info: opaque<GutterItemInfo>() },
	ChangedPaneCommentBlockHover: { info: Schema.NullOr(opaque<CommentBlockHoverInfo>()) },
	// What the boundary and the floating surfaces report.
	FailedPane: { failure: opaque<AsyncResult.Failure<never, unknown>>() },
	ClickedResetBoundary: {},
	EnteredHoverCard: {},
	LeftHoverCard: {},
	CollapsedHoverThread: {},
	ClosedNewCommentForm: {},
})

// `useSync().artifactCommentsCollection` + `useLiveQuery`: the artifact's comment rows.
const artifactCommentsStream = (artifactId: string) =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) =>
		q.from({ comments: artifactCommentsCollection }).where(({ comments }) => eq(comments.artifact_id, artifactId)),
	).pipe(
		// SAFETY: the query selects whole artifact comment rows.
		Stream.map((read) => (read.data ?? EMPTY_COMMENTS) as ReadonlyArray<ArtifactComment>),
	)

// The hover card store's actions, as Commands: they set and clear its timers, so each runs as one step.
const ShowHoverCard = Command.make(
	'app/wired-artifact-viewer/ShowHoverCard',
	{ args: { info: opaque<GutterItemInfo>(), shouldIgnoreMouseEvent: opaque<() => boolean>() } },
	({ info, shouldIgnoreMouseEvent }) =>
		Effect.sync(() => {
			// Suppress hovers triggered by content shifting under a stationary cursor (e.g. artifact search auto-scroll).
			if (shouldIgnoreMouseEvent()) {
				return
			}
			useHoverCardStore.getState().showHoverCard(info)
		}).pipe(Effect.as(Component.noop)),
)

const ScheduleHideHoverCard = Command.make('app/wired-artifact-viewer/ScheduleHideHoverCard', {}, () =>
	Effect.sync(() => {
		useHoverCardStore.getState().scheduleHide()
	}).pipe(Effect.as(Component.noop)),
)

const KeepHoverCardAlive = Command.make('app/wired-artifact-viewer/KeepHoverCardAlive', {}, () =>
	Effect.sync(() => {
		useHoverCardStore.getState().keepAlive()
	}).pipe(Effect.as(Component.noop)),
)

const HideHoverCardNow = Command.make('app/wired-artifact-viewer/HideHoverCardNow', {}, () =>
	Effect.sync(() => {
		useHoverCardStore.getState().hideNow()
	}).pipe(Effect.as(Component.noop)),
)

// `handleBlockClick`: dismiss the hover card, then highlight the clicked block.
const HighlightClickedBlock = Command.make(
	'app/wired-artifact-viewer/HighlightClickedBlock',
	{ args: { editor: Schema.NullOr(opaque<Editor>()), blockPos: Schema.Number } },
	({ editor, blockPos }) =>
		Effect.sync(() => {
			useHoverCardStore.getState().hideNow()
			if (editor?.view) {
				setPendingHighlightBlock(editor.view, blockPos)
			}
		}).pipe(Effect.as(Component.noop)),
)

// `handleCancelHighlight`.
const ClearPendingHighlight = Command.make(
	'app/wired-artifact-viewer/ClearPendingHighlight',
	{ args: { editor: Schema.NullOr(opaque<Editor>()) } },
	({ editor }) =>
		Effect.sync(() => {
			if (editor?.view) {
				setPendingHighlightBlock(editor.view, null)
			}
		}).pipe(Effect.as(Component.noop)),
)

// `handleCommentClick` outside fullscreen: dismiss the hover card and the pending highlight, then show the card for the clicked block.
const ShowClickedCommentCard = Command.make(
	'app/wired-artifact-viewer/ShowClickedCommentCard',
	{ args: { editor: Schema.NullOr(opaque<Editor>()), info: opaque<GutterItemInfo>() } },
	({ editor, info }) =>
		Effect.sync(() => {
			const store = useHoverCardStore.getState()
			store.hideNow()
			if (editor?.view) {
				setPendingHighlightBlock(editor.view, null)
			}
			store.showHoverCard(info)
		}).pipe(Effect.as(Component.noop)),
)

// `fullscreenHoverTimeoutRef`: a new hover cancels the one still waiting (`switch`).
const WaitBeforeHoverHighlight = Command.make(
	'app/wired-artifact-viewer/WaitBeforeHoverHighlight',
	{ mode: 'switch', args: { commentIds: Schema.Array(Schema.String), delayMillis: Schema.Number } },
	({ commentIds, delayMillis }) =>
		Effect.sleep(delayMillis).pipe(Effect.as(LegacyMessage.ElapsedHoverDelay({ commentIds }))),
)

const ReportPaneFailure = Command.make(
	'app/wired-artifact-viewer/ReportPaneFailure',
	{ args: { failure: opaque<AsyncResult.Failure<never, unknown>>() } },
	({ failure }) =>
		reportSentryErrorBoundary({ failure, variant: 'artifact', componentName: 'ArtifactViewer' }).pipe(
			Effect.as(Component.noop),
		),
)

const WiredLegacyArtifactViewer = Html.component({
	name: 'WiredLegacyArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({
		allComments: opaque<ReadonlyArray<ArtifactComment>>(),
		userLookup: opaque<ReadonlyMap<string, UserInfo>>(),
		commentData: opaque<CommentData[]>(),
		computedLineNumbers: opaque<ReadonlyMap<string, number>>(),
		linePositions: opaque<ReadonlyMap<number, number>>(),
		panelThreads: opaque<ReadonlyArray<PanelThread>>(),
		activeGutterInfo: Schema.NullOr(opaque<GutterItemInfo>()),
		activeThread: Schema.NullOr(opaque<CommentThreadGroup>()),
		diffFullscreenOpen: Schema.Boolean,
		editor: Schema.NullOr(opaque<Editor>()),
		pendingCommentAnchor: Schema.NullOr(PendingCommentAnchorSchema),
		selectionRect: Schema.NullOr(Rect),
		newCommentY: Schema.NullOr(NewCommentY),
		hoveredCommentIds: Schema.Array(Schema.String),
		commentPanelHeight: Schema.Number,
		focusRequest: Schema.NullOr(CommentPanelFocusRequest),
		focusNonce: Schema.Number,
		// A new value mounts the viewer pane fresh: `handleReset` of the boundary.
		boundaryAttempt: Schema.Number,
	}),
	message: LegacyMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({
		allComments: EMPTY_COMMENTS,
		userLookup: NO_LOOKUP,
		commentData: [],
		computedLineNumbers: NO_MATCHES,
		linePositions: NO_POSITIONS,
		panelThreads: [],
		activeGutterInfo: useHoverCardStore.getState().activeGutterInfo,
		activeThread: null,
		diffFullscreenOpen: useTaskDiffReviewStore.getState().fullscreenDialogOpen,
		editor: null,
		pendingCommentAnchor: null,
		selectionRect: null,
		newCommentY: null,
		hoveredCommentIds: [],
		commentPanelHeight: 0,
		focusRequest: null,
		focusNonce: 0,
		boundaryAttempt: 0,
	}),
	update: {
		ChangedRawComments: ($, { comments }) => {
			// V1 adapter boundary: consume only the legacy side of the whole-thread partition. V2-anchored roots (and their replies)
			// must never render as V1 general comments or enter V1 counts/threads.
			const allComments = partitionCommentRowsByRootFormat([...comments]).legacy
			return $.evolve({
				allComments,
				commentData: commentDataOf(allComments, $.model.userLookup),
				panelThreads: panelThreadsOf(allComments, $.model.computedLineNumbers),
				activeThread: activeThreadOf($.model.activeGutterInfo, allComments),
			})
		},
		ChangedOrgMembers: ($, { members }) => {
			const userLookup = userLookupOf(members.membersMap)
			if (sameLookup(userLookup, $.model.userLookup)) {
				return $.model
			}
			return $.evolve({ userLookup, commentData: commentDataOf($.model.allComments, userLookup) })
		},
		ChangedActiveGutterInfo: ($, { info }) =>
			$.evolve({ activeGutterInfo: info, activeThread: activeThreadOf(info, $.model.allComments) }),
		ChangedDiffFullscreenOpen: ($, { open }) => $.evolve({ diffFullscreenOpen: open }),
		MatchedBlocks: ($, { linePositions, computedLineNumbers }) => {
			if (
				sameMap(linePositions, $.model.linePositions) &&
				sameMap(computedLineNumbers, $.model.computedLineNumbers)
			) {
				return $.model
			}
			return $.evolve({
				linePositions,
				computedLineNumbers,
				panelThreads: panelThreadsOf($.model.allComments, computedLineNumbers),
			})
		},
		MeasuredNewCommentY: ($, { forTop, y }) => $.evolve({ newCommentY: { forTop, y } }),
		MeasuredCommentPanelHeight: ($, { height }) => $.evolve({ commentPanelHeight: height }),
		// `handleArtifactChromeClick`: clear the comment panel's focus.
		ClickedArtifactChrome: ($) => {
			const nonce = $.model.focusNonce + 1
			return $.evolve({ focusNonce: nonce, focusRequest: { nonce, target: FocusTarget.Clear() } })
		},
		FinishedScrollToComment: ($) => $.emit(Events.FinishedCommentScroll()),
		ElapsedHoverDelay: ($, { commentIds }) => $.evolve({ hoveredCommentIds: commentIds }),

		PickedViewMode: ($, { mode }) => $.emit(Events.RequestedViewMode({ mode })),
		RequestedSearchToggleFromPane: ($) => $.emit(Events.RequestedSearchToggle()),
		RequestedExpandFromPane: ($) => $.emit(Events.RequestedExpand()),
		RequestedCollapseFromPane: ($) => $.emit(Events.RequestedCollapse()),
		RequestedCloseFromPane: ($) => $.emit(Events.RequestedClose()),
		RequestedFullscreenFromPane: ($) => $.emit(Events.RequestedFullscreen()),
		CreatedPaneEditor: ($, { editor }) => $.evolve({ editor }).emit(Events.CreatedEditor({ editor })),

		// `handleCommentClick`.
		ClickedPaneComment: ($, { info }) => {
			if ($.props.displayMode !== 'fullscreen') {
				return $.evolve({ pendingCommentAnchor: null, selectionRect: null }).run(
					ShowClickedCommentCard.make({
						editor: $.model.editor,
						info: { lineNumber: info.lineNumber, comments: info.comments, rect: info.rect },
					}),
				)
			}
			const nonce = $.model.focusNonce + 1
			const request = focusRequestOf(
				nonce,
				info.comments.map((comment) => comment.commentId),
				info.lineNumber,
			)
			return $.evolve({ focusNonce: nonce, focusRequest: request }).run(HideHoverCardNow.make())
		},
		// `handleBlockClick`.
		ClickedPaneBlock: ($, { info }) => {
			if (!info.textContent) {
				// Ignore clicks on empty blocks
				return $.model
			}
			return $.evolve({
				pendingCommentAnchor: {
					commentedUponBlockText: info.textContent,
					previousBlockText: info.previousBlockText,
					nextBlockText: info.nextBlockText,
				},
				selectionRect: rectOf(info.rect),
			}).run(HighlightClickedBlock.make({ editor: $.model.editor, blockPos: info.blockPos }))
		},
		// `handleGutterItemHover`.
		ChangedPaneGutterItemHover: ($, { info }) =>
			info
				? $.run(ShowHoverCard.make({ info, shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent }))
				: $.run(ScheduleHideHoverCard.make()),
		// `handleGutterItemClick`.
		ClickedPaneGutterItem: ($, { info }) => {
			if ($.props.displayMode !== 'fullscreen') {
				return $.model
			}
			const nonce = $.model.focusNonce + 1
			const request = focusRequestOf(
				nonce,
				info.comments.map((comment) => comment.commentId),
				info.lineNumber,
			)
			return $.evolve({ focusNonce: nonce, focusRequest: request }).run(HideHoverCardNow.make())
		},
		// `handleCommentBlockHover`.
		ChangedPaneCommentBlockHover: ($, { info }) => {
			if ($.props.displayMode === 'fullscreen') {
				// Fullscreen: highlight comment cards in the sidebar
				return $.run(
					WaitBeforeHoverHighlight.make({
						commentIds: info ? info.comments.map((c) => c.commentId) : [],
						delayMillis: info ? 100 : 200,
					}),
				)
			}
			// Non-fullscreen: show hover card (same as gutter hover), with the info in the shape of a gutter item
			if (info) {
				return $.run(
					ShowHoverCard.make({
						info: { lineNumber: 0, comments: info.comments, rect: info.rect },
						shouldIgnoreMouseEvent: $.props.shouldIgnoreMouseEvent,
					}),
				)
			}
			return $.run(ScheduleHideHoverCard.make())
		},

		FailedPane: ($, { failure }) => $.run(ReportPaneFailure.make({ failure })),
		ClickedResetBoundary: ($) => $.evolve({ boundaryAttempt: (attempt) => attempt + 1 }),
		// The card keeps itself visible while the mouse is over it.
		EnteredHoverCard: ($) => $.run(KeepHoverCardAlive.make()),
		LeftHoverCard: ($) => $.run(ScheduleHideHoverCard.make()),
		CollapsedHoverThread: ($) => $.run(HideHoverCardNow.make()),
		// `handleCancelHighlight`.
		ClosedNewCommentForm: ($) =>
			$.evolve({ pendingCommentAnchor: null, selectionRect: null }).run(
				ClearPendingHighlight.make({ editor: $.model.editor }),
			),
	},
	subscriptions: ({ props }) => [
		Subscription.make('comments', [props.artifactId], ([artifactId]) =>
			artifactCommentsStream(artifactId).pipe(
				Stream.map((comments) => LegacyMessage.ChangedRawComments({ comments })),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => LegacyMessage.ChangedOrgMembers({ members }))),
		),
		Subscription.make(
			'active-gutter-info',
			zustandStream(useHoverCardStore, (state) => state.activeGutterInfo).pipe(
				Stream.map((info) => LegacyMessage.ChangedActiveGutterInfo({ info })),
			),
		),
		Subscription.make(
			'diff-fullscreen-open',
			zustandStream(useTaskDiffReviewStore, (state) => state.fullscreenDialogOpen).pipe(
				Stream.map((open) => LegacyMessage.ChangedDiffFullscreenOpen({ open })),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		const { displayMode } = props
		const hasAnchor = model.pendingCommentAnchor !== null
		const selectionRect = model.selectionRect

		const containerMount = TrackArtifactContainer({
			displayMode,
			tabKey: props.tabValue ?? '',
			comments: model.allComments,
			editor: model.editor,
			pendingScrollCommentId: props.pendingScrollCommentId ?? null,
			anchorTop: selectionRect === null ? null : selectionRect.top,
		}).pipe(
			Mount.map((signal) => {
				switch (signal.kind) {
					case 'Matched':
						return LegacyMessage.MatchedBlocks({
							linePositions: signal.linePositions,
							computedLineNumbers: signal.computedLineNumbers,
						})
					case 'MeasuredNewCommentY':
						return LegacyMessage.MeasuredNewCommentY({ forTop: signal.forTop, y: signal.y })
					case 'ClickedChrome':
						return LegacyMessage.ClickedArtifactChrome()
					case 'FinishedScroll':
						return LegacyMessage.FinishedScrollToComment()
				}
			}),
		)

		// The viewer pane inside the error boundary: a failing pane shows the fallback and is reported to Sentry.
		const pane = WiredArtifactViewerPane(h, {
			key: `viewer-${model.boundaryAttempt}`,
			props: {
				content: props.content,
				fileName: props.fileName,
				imageUrl: props.imageUrl,
				htmlSrcDoc: props.htmlSrcDoc,
				iframeRenderKey: props.iframeRenderKey,
				storageType: props.storageType,
				class: props.class,
				defaultView: props.defaultView,
				tabValue: props.tabValue,
				showResizeHotkeys: props.showResizeHotkeys,
				stickyHeader: props.stickyHeader,
				canExpand: props.canExpand,
				canCollapse: props.canCollapse,
				noBorder: props.noBorder,
				canClose: props.canClose,
				showHotkeyHints: props.showHotkeyHints,
				canFullscreen: props.canFullscreen,
				isFullscreen: props.isFullscreen,
				hideHeader: props.hideHeader,
				hideCommentGutter: props.hideCommentGutter,
				compactCommentGutter: props.compactCommentGutter,
				searchEnabled: props.searchEnabled,
				canToggleSearch: props.canToggleSearch,
				hasSearchBar: props.hasSearchBar,
				searchQuery: props.searchQuery,
				searchCurrentMatch: props.searchCurrentMatch,
				showDownloadButton: props.showDownloadButton,
				structuredSearch: props.structuredSearch,
				viewerKey: `${props.artifactId}-${props.tabValue ?? 'rendered'}`,
				comments: model.commentData,
				gutterClickEnabled: displayMode === 'fullscreen',
			},
			onEmit: {
				RequestedViewMode: ({ mode }) => LegacyMessage.PickedViewMode({ mode }),
				RequestedSearchToggle: () => LegacyMessage.RequestedSearchToggleFromPane(),
				RequestedExpand: () => LegacyMessage.RequestedExpandFromPane(),
				RequestedCollapse: () => LegacyMessage.RequestedCollapseFromPane(),
				RequestedClose: () => LegacyMessage.RequestedCloseFromPane(),
				RequestedFullscreen: () => LegacyMessage.RequestedFullscreenFromPane(),
				CreatedEditor: ({ editor }) => LegacyMessage.CreatedPaneEditor({ editor }),
				ClickedComment: ({ info }) => LegacyMessage.ClickedPaneComment({ info }),
				ClickedBlock: ({ info }) => LegacyMessage.ClickedPaneBlock({ info }),
				ChangedGutterItemHover: ({ info }) => LegacyMessage.ChangedPaneGutterItemHover({ info }),
				ClickedGutterItem: ({ info }) => LegacyMessage.ClickedPaneGutterItem({ info }),
				ChangedCommentBlockHover: ({ info }) => LegacyMessage.ChangedPaneCommentBlockHover({ info }),
			},
			slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
			fallback: sentryErrorBoundaryFallback(h, {
				variant: 'artifact',
				onReset: LegacyMessage.ClickedResetBoundary(),
			}),
			onFailure: (failure) => LegacyMessage.FailedPane({ failure }),
		})

		// `getMarkdownContextForComment`: reads the editor when "Copy for LLM" is clicked.
		const getMarkdownContextForComment: GetMarkdownContextForComment = (commentId) =>
			markdownContextOf(model.editor, model.allComments, commentId)

		const newCommentForm = (key: string) =>
			WiredNewCommentForm(h, {
				key,
				props: {
					artifactId: props.artifactId,
					taskId: props.taskId,
					resourceOwnerUserId: props.resourceOwnerUserId,
					anchor: model.pendingCommentAnchor ?? undefined,
					canClose: true,
				},
				onEmit: { RequestedClose: () => LegacyMessage.ClosedNewCommentForm() },
			})

		if (displayMode === 'fullscreen') {
			// Compute newCommentY relative to the artifact container's scroll position: measured by the container's mount
			// for the current selection, and the top while it has not measured yet.
			const measured = model.newCommentY
			let newCommentY: number | undefined
			if (selectionRect !== null && measured !== null && measured.forTop === selectionRect.top) {
				newCommentY = measured.y
			} else if (hasAnchor) {
				// Fallback: position at top if we don't have rect info
				newCommentY = 0
			}

			const threadChildren = model.panelThreads.map(
				({ thread, isOutdated }) =>
					[
						thread.root.id,
						[
							WiredCommentThread(h, {
								key: thread.root.id,
								props: {
									thread,
									artifactFilename: props.fileName,
									getMarkdownContextForComment,
									isOutdated,
								},
								onEmit: { Collapsed: () => LegacyMessage.CollapsedHoverThread() },
							}),
						],
					] as const,
			)
			const formChildren = hasAnchor ? [[NEW_COMMENT_KEY, [newCommentForm(NEW_COMMENT_KEY)]] as const] : []
			const children = new Map([...threadChildren, ...formChildren])

			return ResizablePanelGroup(h, {
				props: {
					orientation: 'horizontal',
					disabled: model.diffFullscreenOpen,
					panels: [
						{ id: 'artifact', defaultSize: '65%', minSize: '40%' },
						{ id: 'comments', defaultSize: '35%', minSize: '20%', maxSize: '60%' },
					],
				},
				onEmit: {
					ChangedLayout: () => undefined,
					SettledLayout: () => undefined,
					ResizedPanel: () => undefined,
					HandledCommand: () => undefined,
				},
				view: (group) =>
					ResizableGroupRoot(h, group, {
						class: 'h-auto w-full overflow-visible',
						style: { height: 'auto', overflow: 'visible' },
					}).children(
						ResizablePanel(h, group, { id: 'artifact', style: { overflow: 'visible' } }).children(
							h.div.onMount(containerMount).children(pane),
						),
						ResizableHandle(h, group, {
							after: 'artifact',
							withHandle: true,
							class: 'sticky top-0 h-[calc(100vh-49px)] self-start border-l border-border',
						}),
						ResizablePanel(h, group, { id: 'comments', style: { overflow: 'visible' } }).children(
							h.div
								.class('p-3')
								.onMount(
									TrackCommentPanelHeight().pipe(
										Mount.map((height) => LegacyMessage.MeasuredCommentPanelHeight({ height })),
									),
								)
								.children(
									ArtifactCommentPanel(h, {
										props: {
											comments: model.allComments,
											linePositions: model.linePositions,
											computedLineNumbers: model.computedLineNumbers,
											newCommentY,
											containerHeight: model.commentPanelHeight,
											highlightedCommentIds: model.hoveredCommentIds,
											focusRequest: model.focusRequest ?? undefined,
										},
										view: (artifactCommentPanel) =>
											ArtifactCommentPanelView(h, artifactCommentPanel, { children }),
									}),
								),
						),
					),
			})
		}

		const activeGutterInfo = model.activeGutterInfo
		const activeThread = model.activeThread
		const showHoverCard = activeGutterInfo !== null && activeThread !== null && !hasAnchor
		const hoverTop =
			activeGutterInfo === null ? 0 : Math.max(8, Math.min(activeGutterInfo.rect.top, window.innerHeight - 400))
		// Position card so its right edge aligns with avatar's right edge (no gap)
		const hoverLeft = activeGutterInfo === null ? 0 : Math.max(8, activeGutterInfo.rect.right - 480)

		const formTop =
			selectionRect === null ? 0 : Math.max(8, Math.min(selectionRect.bottom + 8, window.innerHeight - 240))
		const formLeft = selectionRect === null ? 0 : Math.max(8, Math.min(selectionRect.left, window.innerWidth - 488))

		return h.div
			.class('relative overflow-x-hidden')
			.onMount(containerMount)
			.children(
				pane,
				// Interactive thread card — appears on hover, stays while mouse is over it
				// Hide hover card when new comment form is open to avoid overlapping dialogs
				showHoverCard
					? h.div
							.class('fixed z-50')
							.style({ top: `${hoverTop}px`, left: `${hoverLeft}px` })
							.on('mouseenter', LegacyMessage.EnteredHoverCard())
							.on('mouseleave', LegacyMessage.LeftHoverCard())
							.children(
								h.div
									.class(
										'w-[30rem] max-h-96 overflow-auto shadow-lg bg-popover rounded-md border border-border outline outline-2 outline-accent',
									)
									.children(
										WiredCommentThread(h, {
											key: 'hover-thread',
											props: {
												thread: activeThread,
												artifactFilename: props.fileName,
												getMarkdownContextForComment,
												canCollapse: true,
											},
											onEmit: { Collapsed: () => LegacyMessage.CollapsedHoverThread() },
										}),
									),
							)
					: null,
				// Floating new comment form — positioned near the selection
				hasAnchor && selectionRect !== null
					? h.div
							.class('fixed z-50')
							.style({
								top: `${formTop}px`,
								left: `${formLeft}px`,
								// textarea max-height: viewport - top - 48px bottom padding - ~45px form chrome above textarea
								'--textarea-max-h': `${window.innerHeight - formTop - 96}px`,
							})
							.children(
								h.div
									.class(
										'bg-popover border border-border rounded-md shadow-lg w-[30rem] outline outline-2 outline-accent [&_textarea]:max-h-[var(--textarea-max-h)]',
									)
									.children(newCommentForm('floating-new-comment')),
							)
					: null,
			)
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// The boundary
// ---------------------------------------------------------------------------------------------------------------------

const WiredArtifactViewerMessage = UiSchema.TaggedEnum({ ForwardedViewerEvent: { event: opaque<WiredEvent>() } })

/** Wired Markdown review boundary: the review viewer, or the legacy viewer with its comments. */
export const WiredArtifactViewer = Html.component({
	name: 'WiredArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({}),
	message: WiredArtifactViewerMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ForwardedViewerEvent: ($, { event }) => $.emit(event),
	},
	view: (h) => {
		const props: Props = h.props
		const slots = { actionsMenu: h.slots.actionsMenu, search: h.slots.search }
		const onEmit = (event: WiredEvent) => WiredArtifactViewerMessage.ForwardedViewerEvent({ event })
		return props.mode.kind === 'review'
			? WiredReviewArtifactViewer(h, { key: 'review', props, onEmit, slots })
			: WiredLegacyArtifactViewer(h, { key: 'legacy', props, onEmit, slots })
	},
})
