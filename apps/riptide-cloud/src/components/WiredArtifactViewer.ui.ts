import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { Editor } from '@humanlayer/ui/artifact-viewer-v2'
import { NEW_COMMENT_KEY, type CommentThreadGroup } from '@humanlayer/ui/components/artifact-comment-panel.ui'
import {
	ArtifactCommentPanel,
	ArtifactCommentPanelView,
	CommentPanelFocusRequest,
	commentThreads,
} from '@humanlayer/ui/components/artifact-comment-panel.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import { CopyCommentText } from '@humanlayer/ui/components/comment-card.ui'
import type { UserInfo } from '@humanlayer/ui/components/comment-thread.ui'
import { CommentThread } from '@humanlayer/ui/components/comment-thread.ui'
import {
	type CommentsBulkActionsState,
	CommentsBulkActionsDropdownView,
	commentsBulkActionOutcome,
} from '@humanlayer/ui/components/comments-bulk-actions-dropdown.ui'
import {
	clearNewCommentDraft,
	NewCommentForm,
	PendingCommentAnchorSchema,
} from '@humanlayer/ui/components/new-comment-form.ui'
import {
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { partitionCommentRowsByRootFormat } from '@humanlayer/ui/lib/artifact-comment-format'
import { type GetMarkdownContextForComment, getCommentColorForUser } from '@humanlayer/ui/lib/comment-utils'
import { isMarkdownFile } from '@humanlayer/ui/lib/file-types'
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
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import { createCommentActions } from '@/actions/comments'
import type { ArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

import {
	ArtifactViewerV2,
	ArtifactViewerV2Events,
	cloudLanguageRenderersUi,
} from './artifact-viewer-v2/ArtifactViewerV2.ui'
import {
	type ArtifactVersionsState,
	artifactVersionsStream,
	noVersionSelections,
	retryArtifactVersions,
	selectVersionDestination,
	selectVersionSource,
	type VersionSelectionByArtifact,
} from './artifact-viewer-v2/useArtifactVersions.ui'
import { ArtifactViewerVersionToggle } from './ArtifactViewerVersionToggle.ui'

// The port of `WiredArtifactViewer`, Riptide Cloud's Markdown review boundary: the review viewer (`ArtifactViewerV2`) by default,
// or, for a non-Markdown file or an artifact switched to the legacy viewer, `ArtifactViewer` with its comment panel (fullscreen)
// or hover thread and floating form (sidebar).
//
//   WiredArtifactViewer(h, {
//     props: { artifactId, taskId, resourceOwnerUserId, displayMode, content, fileName?, ..., searchQuery?, searchEnabled? },
//     onEmit: { RequestedViewMode: ({ mode }) => msg, RequestedSearchToggle, RequestedExpand, RequestedCollapse, RequestedClose,
//               RequestedFullscreen, CreatedEditor: ({ editor }) => msg },
//     slots: { actionsMenu?, search? },
//   })
//
// What React took as callbacks, refs and children:
//   - `onTabValueChange` is `RequestedViewMode`; `onExpand`, `onCollapse`, `onClose` and `onFullscreen` are the four requests, and the
//     legacy header draws each button only when its `canExpand`, `canCollapse`, `canClose` or `canFullscreen` prop is true.
//   - `onSearchToggleRequest` is `RequestedSearchToggle` plus `canToggleSearch: true`; `children` is the `search` slot plus
//     `hasSearchBar: true`; `actionsMenu` is the `actionsMenu` slot; `structuredSearchRef` is `structuredSearch: { query, activeIndex }`.
//   - `editorRef` is `CreatedEditor`, sent each time the viewer has a new editor (React cleared the ref when the viewer went away, which
//     no event can say).
//   - `className` is `class`.
// Deviations: the hover card cannot stop the propagation of its mouse and pointer events (a kit gap), the comment panel's scroll follows
// the artifact's one frame late (the Model carries it), the bulk comment actions have a `display: contents` element around popup and
// trigger (the kit needs one), and React's `lastBlockAnchorRef` (written, never read) is not kept.

const DisplayModeSchema = Schema.Literals(['sidebar', 'fullscreen'])

const SearchCurrentMatchSchema = opaque<ArtifactSearchCurrentMatch | null>()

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
	displayMode: DisplayModeSchema,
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
})
type WiredEvent = typeof WiredArtifactViewerEvents.Type

const Events = WiredArtifactViewerEvents

// ---------------------------------------------------------------------------------------------------------------------
// The review viewer
// ---------------------------------------------------------------------------------------------------------------------

type ViewerV2Event = typeof ArtifactViewerV2Events.Type

const ReviewMessage = UiSchema.TaggedEnum({
	ChangedVersions: { versions: opaque<ArtifactVersionsState>() },
	ForwardedViewerEvent: { event: opaque<ViewerV2Event>() },
})

const RetryVersions = Command.make(
	'cloud/wiredArtifactViewer/RetryVersions',
	{ args: { artifactId: Schema.String, sourceId: Schema.NullOr(Schema.String), destinationId: Schema.String } },
	({ artifactId, sourceId, destinationId }) =>
		retryArtifactVersions(artifactId, sourceId, destinationId).pipe(Effect.as(Component.noop)),
)

const viewModeOf = (props: Props): ArtifactViewMode => props.tabValue ?? props.defaultView ?? 'rendered'

// `WiredArtifactViewerV2`: `useArtifactVersions` feeding `ArtifactViewerV2`. The hook's `useState` is the Model's selections.
const WiredReviewArtifactViewer = Html.component({
	name: 'WiredReviewArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({
		selections: opaque<VersionSelectionByArtifact>(),
		versions: Schema.NullOr(opaque<ArtifactVersionsState>()),
	}),
	message: ReviewMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({ selections: noVersionSelections, versions: null }),
	update: {
		ChangedVersions: ($, { versions }) => $.evolve({ versions }),
		ForwardedViewerEvent: ($, { event }) =>
			ArtifactViewerV2Events.match(event, {
				RequestedViewMode: ({ mode }) => $.emit(Events.RequestedViewMode({ mode })),
				RequestedSearchToggle: () => $.emit(Events.RequestedSearchToggle()),
				CreatedEditor: ({ editor }) => $.emit(Events.CreatedEditor({ editor })),
				PickedVersionSource: ({ id }) =>
					$.evolve({
						selections: selectVersionSource(
							$.model.selections,
							$.props.artifactId,
							$.model.versions?.destinationId ?? 'latest',
							id,
						),
					}),
				PickedVersionDestination: ({ id }) =>
					$.evolve({
						selections: selectVersionDestination(
							$.model.selections,
							$.props.artifactId,
							$.model.versions?.sourceId ?? null,
							id,
						),
					}),
				RequestedVersionRetry: () =>
					$.run(
						RetryVersions.make({
							artifactId: $.props.artifactId,
							sourceId: $.model.versions?.sourceId ?? null,
							destinationId: $.model.versions?.destinationId ?? 'latest',
						}),
					),
			}),
	},
	subscriptions: ({ props, model }) => {
		const requested = model.selections.get(props.artifactId)
		return [
			Subscription.make(
				'versions',
				[
					props.artifactId,
					props.content,
					viewModeOf(props) === 'diff',
					requested?.sourceId ?? null,
					requested?.destinationId ?? null,
				],
				([artifactId, currentContent, enabled, sourceId, destinationId]) =>
					artifactVersionsStream({
						artifactId,
						currentContent,
						enabled,
						requested:
							sourceId !== null && destinationId !== null ? { sourceId, destinationId } : undefined,
					}).pipe(Stream.map((versions) => ReviewMessage.ChangedVersions({ versions }))),
			),
		]
	},
	view: (h, model) => {
		const props = h.props
		return ArtifactViewerV2(h, {
			props: {
				artifactId: props.artifactId,
				taskId: props.taskId,
				resourceOwnerUserId: props.resourceOwnerUserId,
				content: props.content,
				fileName: props.fileName ?? 'artifact.md',
				viewMode: viewModeOf(props),
				searchQuery: props.searchQuery,
				searchCurrentMatch: props.searchCurrentMatch,
				searchEnabled: props.searchEnabled,
				showSearchButton: props.canToggleSearch,
				hideHeader: props.hideHeader,
				hasSearchBar: props.hasSearchBar,
				versionDiff: model.versions ?? undefined,
			},
			onEmit: (event) => ReviewMessage.ForwardedViewerEvent({ event }),
			slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// What the hooks of the legacy viewer derived
// ---------------------------------------------------------------------------------------------------------------------

type CommentActions = ReturnType<typeof createCommentActions>

// @tiptap/core is not a dependency of cloud: the type is read off the editor's markdown manager.
type JSONContent = Parameters<NonNullable<Editor['markdown']>['serialize']>[0]

const EMPTY_COMMENTS: ReadonlyArray<ArtifactComment> = []
const NO_LOOKUP: ReadonlyMap<string, UserInfo> = new Map()
const NO_MATCHES: ReadonlyMap<string, number> = new Map()
const NO_POSITIONS: ReadonlyMap<number, number> = new Map()

const NO_USER_INFO: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	advancedMetricsAvailable: false,
	advancedMetricsVisible: false,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

// The hover card and the floating form hover over the viewer, near the gutter avatar or the selection.
const HOVER_SHOW_DELAY_MILLIS = 200
const HOVER_HIDE_DELAY_MILLIS = 400
const HIGHLIGHT_SHOW_DELAY_MILLIS = 100
const HIGHLIGHT_HIDE_DELAY_MILLIS = 200

interface PanelThread {
	readonly thread: CommentThreadGroup
	readonly isOutdated: boolean
}

const Rect = Schema.Struct({ top: Schema.Number, bottom: Schema.Number, left: Schema.Number, right: Schema.Number })
type Rect = typeof Rect.Type

const rectOf = (rect: DOMRect): Rect => ({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right })

const NewCommentY = Schema.Struct({ forTop: Schema.Number, y: Schema.Number })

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

// `unresolvedThreads`: the threads the bulk actions dropdown acts on.
const unresolvedThreadsOf = (allComments: ReadonlyArray<ArtifactComment>) => {
	const activeComments = allComments.filter((c) => !c.is_deleted && !c.is_resolved)
	const rootComments = activeComments.filter((c) => !c.reply_to_comment_id)
	return rootComments.map((root) => {
		const replies = allComments.filter((c) => !c.is_deleted && c.reply_to_comment_id === root.id)
		return {
			markdownContext:
				root.commented_upon_block_text || root.previous_block_text || root.next_block_text
					? {
							previousMarkdown: root.previous_block_text,
							currentMarkdown: root.commented_upon_block_text,
							nextMarkdown: root.next_block_text,
						}
					: null,
			rootComment: {
				id: root.id,
				contentText: root.content_text,
				isResolved: root.is_resolved,
				createdByUserId: root.created_by_user_id,
			},
			replies: replies.map((r) => ({
				id: r.id,
				contentText: r.content_text,
				isResolved: r.is_resolved,
				createdByUserId: r.created_by_user_id,
			})),
		}
	})
}

type UnresolvedThreads = ReturnType<typeof unresolvedThreadsOf>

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

	let bestIdx = -1
	let bestScore = 0
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i]
		if (block === undefined || block.text !== comment.commented_upon_block_text) {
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
	comments: opaque<ReadonlyArray<ArtifactComment>>(),
	editor: Schema.NullOr(opaque<Editor>()),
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
	| { readonly kind: 'Scrolled'; readonly scrollTop: number }

// One mount does all the artifact container needs from its DOM (an element takes one): matching the comments to the editor's blocks
// (and, in fullscreen, their Y positions), the click that clears the comment panel's focus, the scroll the comment panel follows
// and the new-comment form's position.
const TrackArtifactContainer = Mount.makeStream(
	'cloud/wiredArtifactViewer/TrackArtifactContainer',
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

				let scrollFrame: number | null = null
				const onScroll = () => {
					if (args.displayMode !== 'fullscreen' || scrollFrame !== null) {
						return
					}
					scrollFrame = requestAnimationFrame(() => {
						scrollFrame = null
						offer({ kind: 'Scrolled', scrollTop: node.scrollTop })
					})
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('scroll', onScroll)),
					() =>
						Effect.sync(() => {
							node.removeEventListener('scroll', onScroll)
							if (scrollFrame !== null) {
								cancelAnimationFrame(scrollFrame)
							}
						}),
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

						// This site keeps `pos: pos + 1` and a 1-based `idx` as its downstream position basis (coordsAtPos / line number);
						// the shared matcher only needs `text` + context for matching.
						const blocks: MatchableBlock[] = []
						const idxByBlock: number[] = []
						let blockIdx = 0
						editor.state.doc.descendants((child, pos) => {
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

					// React observed the container only in fullscreen, where it held the ref.
					const observer = new ResizeObserver(onUpdate)
					if (next.displayMode === 'fullscreen') {
						observer.observe(node)
					}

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

				let started = false
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						const previous = args
						args = next
						const matchingChanged =
							!started ||
							previous.comments !== next.comments ||
							previous.displayMode !== next.displayMode ||
							previous.editor !== next.editor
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
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

type PanelContainerSignal = { readonly kind: 'MeasuredHeight'; readonly height: number }

// The comment panel's container: its visible height (`useMountEffect`'s ResizeObserver), and the scroll it takes from the artifact's.
const TrackCommentPanelContainer = Mount.makeStream(
	'cloud/wiredArtifactViewer/TrackCommentPanelContainer',
	{ args: { scrollTop: Schema.Number } },
	(node: HTMLElement, initial, changes) =>
		Stream.callback<PanelContainerSignal>(
			Effect.fnUntraced(function* (queue) {
				const observer = yield* Effect.acquireRelease(
					Effect.sync(
						() =>
							new ResizeObserver((entries) => {
								const entry = entries[0]
								if (entry === undefined) {
									return
								}
								Queue.offerUnsafe(queue, { kind: 'MeasuredHeight', height: entry.contentRect.height })
							}),
					),
					(resizeObserver) => Effect.sync(() => resizeObserver.disconnect()),
				)
				observer.observe(node)

				let scrollTop = initial.scrollTop
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						if (next.scrollTop !== scrollTop) {
							scrollTop = next.scrollTop
							node.scrollTop = next.scrollTop
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// ---------------------------------------------------------------------------------------------------------------------
// The legacy viewer
// ---------------------------------------------------------------------------------------------------------------------

const LegacyMessage = UiSchema.TaggedEnum({
	// Facts the sync engine, the queries and the mounts report.
	ChangedRawComments: { comments: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedCommentActions: { actions: Schema.NullOr(opaque<CommentActions>()) },
	MatchedBlocks: {
		linePositions: opaque<ReadonlyMap<number, number>>(),
		computedLineNumbers: opaque<ReadonlyMap<string, number>>(),
	},
	MeasuredNewCommentY: { forTop: Schema.Number, y: Schema.Number },
	MeasuredCommentPanelHeight: { height: Schema.Number },
	ScrolledArtifact: { scrollTop: Schema.Number },
	ClickedArtifactChrome: {},
	ElapsedGutterDelay: { info: Schema.NullOr(opaque<GutterItemInfo>()) },
	ElapsedHighlightDelay: { commentIds: Schema.Array(Schema.String) },
	// What the viewer reports.
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggleFromViewer: {},
	RequestedExpandFromViewer: {},
	RequestedCollapseFromViewer: {},
	RequestedCloseFromViewer: {},
	RequestedFullscreenFromViewer: {},
	CreatedViewerEditor: { editor: opaque<Editor>() },
	ClickedViewerComment: { info: opaque<CommentClickInfo>() },
	ClickedViewerBlock: { info: opaque<BlockClickInfo>() },
	ChangedViewerGutterItemHover: { info: Schema.NullOr(opaque<GutterItemInfo>()) },
	ClickedViewerGutterItem: { info: opaque<GutterItemInfo>() },
	ChangedViewerCommentBlockHover: { info: Schema.NullOr(opaque<CommentBlockHoverInfo>()) },
	// What the threads, the bulk actions, the form and the hover card report.
	PickedBulkAction: { action: Schema.Literals(['copy', 'send', 'send-and-resolve', 'resolve-all']) },
	DeletedComment: { commentId: Schema.String },
	EditedComment: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
	ResolvedComment: { commentId: Schema.String },
	UnresolvedComment: { commentId: Schema.String },
	CollapsedHoverThread: {},
	EnteredHoverCard: {},
	LeftHoverCard: {},
	SubmittedNewComment: {
		contentText: Schema.String,
		contentJson: Schema.String,
		anchor: Schema.optional(PendingCommentAnchorSchema),
	},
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

// `useMemo(createCommentActions(...), [artifactCommentsCollection, client, confirmTx.artifactComments])`: the actions are made once
// per sync context, as the memo made them once per its dependencies.
const commentActionsStream = () =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync) =>
			bridgeStream(SyncInternalBridge).pipe(
				Stream.switchMap((internal) =>
					bridgeStream(ApiBridge).pipe(
						Stream.map((api): CommentActions | null => {
							if (sync === null || internal === null) {
								return null
							}
							return createCommentActions(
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
	)

const ActionsArg = Schema.NullOr(opaque<CommentActions>())

// `hoverTimeoutRef`: a new timer cancels the one still waiting (`switch`); no delay only cancels.
const ScheduleGutterInfo = Command.make(
	'cloud/wiredArtifactViewer/ScheduleGutterInfo',
	{
		mode: 'switch',
		args: { info: Schema.NullOr(opaque<GutterItemInfo>()), delayMillis: Schema.NullOr(Schema.Number) },
	},
	({ info, delayMillis }) =>
		Effect.gen(function* () {
			if (delayMillis === null) {
				return Component.noop
			}
			yield* Effect.sleep(delayMillis)
			return LegacyMessage.ElapsedGutterDelay({ info })
		}),
)

// `fullscreenHoverTimeoutRef`: a new hover cancels the one still waiting (`switch`).
const WaitBeforeHoverHighlight = Command.make(
	'cloud/wiredArtifactViewer/WaitBeforeHoverHighlight',
	{ mode: 'switch', args: { commentIds: Schema.Array(Schema.String), delayMillis: Schema.Number } },
	({ commentIds, delayMillis }) =>
		Effect.sleep(delayMillis).pipe(Effect.as(LegacyMessage.ElapsedHighlightDelay({ commentIds }))),
)

// `handleBlockClick`: highlight the clicked block.
const HighlightClickedBlock = Command.make(
	'cloud/wiredArtifactViewer/HighlightClickedBlock',
	{ args: { editor: Schema.NullOr(opaque<Editor>()), blockPos: Schema.Number } },
	({ editor, blockPos }) =>
		Effect.sync(() => {
			if (editor?.view) {
				setPendingHighlightBlock(editor.view, blockPos)
			}
			return Component.noop
		}),
)

// `handleCancelHighlight` and the other places that cleared the pending highlight.
const ClearPendingHighlight = Command.make(
	'cloud/wiredArtifactViewer/ClearPendingHighlight',
	{ args: { editor: Schema.NullOr(opaque<Editor>()) } },
	({ editor }) =>
		Effect.sync(() => {
			if (editor?.view) {
				setPendingHighlightBlock(editor.view, null)
			}
			return Component.noop
		}),
)

// `handleCreateComment`: nothing is created before the user and organization are known. The form clears its draft either way.
const CreateComment = Command.make(
	'cloud/wiredArtifactViewer/CreateComment',
	{
		args: {
			actions: ActionsArg,
			user: opaque<UserInfoState>(),
			artifactId: Schema.String,
			taskId: Schema.String,
			resourceOwnerUserId: Schema.String,
			contentText: Schema.String,
			contentJson: Schema.String,
			anchor: Schema.optional(PendingCommentAnchorSchema),
		},
	},
	({ actions, user, artifactId, taskId, resourceOwnerUserId, contentText, contentJson, anchor }) =>
		Effect.sync(() => {
			const { dbOrganizationId, userId } = user
			if (actions !== null && dbOrganizationId && userId) {
				actions.createComment({
					id: uuidv7(),
					organizationId: dbOrganizationId,
					resourceOwnerUserId,
					taskId,
					createdByUserId: userId,
					artifactId,
					contentText,
					contentJson: contentJson ?? undefined,
					commentedUponBlockText: anchor?.commentedUponBlockText,
					previousBlockText: anchor?.previousBlockText,
					nextBlockText: anchor?.nextBlockText,
				})
				toast.success('Comment added', { duration: 3000, closeButton: true })
			}
			clearNewCommentDraft(artifactId)
			return Component.noop
		}),
)

const DeleteComment = Command.make(
	'cloud/wiredArtifactViewer/DeleteComment',
	{ args: { actions: ActionsArg, commentId: Schema.String } },
	({ actions, commentId }) =>
		Effect.gen(function* () {
			if (actions !== null) {
				yield* Effect.tryPromise(() => actions.deleteComment({ commentId })).pipe(
					Effect.catch((error) => Effect.logError(error)),
				)
			}
			return Component.noop
		}),
)

const EditComment = Command.make(
	'cloud/wiredArtifactViewer/EditComment',
	{
		args: {
			actions: ActionsArg,
			commentId: Schema.String,
			contentText: Schema.String,
			contentJson: Schema.String,
		},
	},
	({ actions, commentId, contentText, contentJson }) =>
		Effect.sync(() => {
			actions?.editComment({ commentId, contentText, contentJson })
			return Component.noop
		}),
)

const SetCommentResolved = Command.make(
	'cloud/wiredArtifactViewer/SetCommentResolved',
	{ args: { actions: ActionsArg, commentId: Schema.String, isResolved: Schema.Boolean } },
	({ actions, commentId, isResolved }) =>
		Effect.sync(() => {
			actions?.resolveComment({ commentId, isResolved })
			return Component.noop
		}),
)

const ResolveAllComments = Command.make(
	'cloud/wiredArtifactViewer/ResolveAllComments',
	{ args: { actions: ActionsArg, artifactId: Schema.String } },
	({ actions, artifactId }) =>
		Effect.sync(() => {
			actions?.resolveAllComments({ artifactId })
			return Component.noop
		}),
)

// `handleReplyComment`, which a thread calls from its own Command.
const replyToComment = (
	input: {
		readonly actions: CommentActions | null
		readonly user: UserInfoState
		readonly artifactId: string
		readonly taskId: string
		readonly resourceOwnerUserId: string
	},
	replyToCommentId: string,
	contentText: string,
	contentJson: string,
) => {
	const { dbOrganizationId, userId } = input.user
	if (input.actions === null || !dbOrganizationId || !userId) {
		return
	}
	input.actions.createComment({
		id: uuidv7(),
		organizationId: dbOrganizationId,
		resourceOwnerUserId: input.resourceOwnerUserId,
		taskId: input.taskId,
		createdByUserId: userId,
		artifactId: input.artifactId,
		contentText,
		contentJson: contentJson ?? undefined,
		replyToCommentId,
	})
}

const WiredLegacyArtifactViewer = Html.component({
	name: 'WiredLegacyArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({
		allComments: opaque<ReadonlyArray<ArtifactComment>>(),
		userLookup: opaque<ReadonlyMap<string, UserInfo>>(),
		user: opaque<UserInfoState>(),
		commentActions: ActionsArg,
		commentData: opaque<CommentData[]>(),
		bulkThreads: opaque<UnresolvedThreads>(),
		computedLineNumbers: opaque<ReadonlyMap<string, number>>(),
		linePositions: opaque<ReadonlyMap<number, number>>(),
		panelThreads: opaque<ReadonlyArray<PanelThread>>(),
		activeGutterInfo: Schema.NullOr(opaque<GutterItemInfo>()),
		activeThread: Schema.NullOr(opaque<CommentThreadGroup>()),
		editor: Schema.NullOr(opaque<Editor>()),
		pendingCommentAnchor: Schema.NullOr(PendingCommentAnchorSchema),
		selectionRect: Schema.NullOr(Rect),
		newCommentY: Schema.NullOr(NewCommentY),
		hoveredCommentIds: Schema.Array(Schema.String),
		commentPanelHeight: Schema.Number,
		artifactScrollTop: Schema.Number,
		focusRequest: Schema.NullOr(CommentPanelFocusRequest),
		focusNonce: Schema.Number,
	}),
	message: LegacyMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: () => ({
		allComments: EMPTY_COMMENTS,
		userLookup: NO_LOOKUP,
		user: NO_USER_INFO,
		commentActions: null,
		commentData: [],
		bulkThreads: [],
		computedLineNumbers: NO_MATCHES,
		linePositions: NO_POSITIONS,
		panelThreads: [],
		activeGutterInfo: null,
		activeThread: null,
		editor: null,
		pendingCommentAnchor: null,
		selectionRect: null,
		newCommentY: null,
		hoveredCommentIds: [],
		commentPanelHeight: 0,
		artifactScrollTop: 0,
		focusRequest: null,
		focusNonce: 0,
	}),
	update: {
		ChangedRawComments: ($, { comments }) => {
			// V1 adapter boundary: consume only the legacy side of the whole-thread partition. V2-anchored roots (and their replies)
			// must never render as Cloud V1 general comments or enter V1 counts/threads.
			const allComments = partitionCommentRowsByRootFormat([...comments]).legacy
			return $.evolve({
				allComments,
				commentData: commentDataOf(allComments, $.model.userLookup),
				bulkThreads: unresolvedThreadsOf(allComments),
				panelThreads: panelThreadsOf(allComments, $.model.computedLineNumbers),
				activeThread: activeThreadOf($.model.activeGutterInfo, allComments),
			})
		},
		ChangedOrgMembers: ($, { members }) => {
			if (sameLookup(members.identityMap, $.model.userLookup)) {
				return $.model
			}
			const userLookup = members.identityMap
			return $.evolve({ userLookup, commentData: commentDataOf($.model.allComments, userLookup) })
		},
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedCommentActions: ($, { actions }) => $.evolve({ commentActions: actions }),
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
		ScrolledArtifact: ($, { scrollTop }) => $.evolve({ artifactScrollTop: scrollTop }),
		// `handleArtifactChromeClick`: clear the comment panel's focus.
		ClickedArtifactChrome: ($) => {
			const nonce = $.model.focusNonce + 1
			return $.evolve({ focusNonce: nonce, focusRequest: { nonce, target: FocusTarget.Clear() } })
		},
		ElapsedGutterDelay: ($, { info }) =>
			$.evolve({ activeGutterInfo: info, activeThread: activeThreadOf(info, $.model.allComments) }),
		ElapsedHighlightDelay: ($, { commentIds }) => $.evolve({ hoveredCommentIds: commentIds }),

		PickedViewMode: ($, { mode }) => $.emit(Events.RequestedViewMode({ mode })),
		RequestedSearchToggleFromViewer: ($) => $.emit(Events.RequestedSearchToggle()),
		RequestedExpandFromViewer: ($) => $.emit(Events.RequestedExpand()),
		RequestedCollapseFromViewer: ($) => $.emit(Events.RequestedCollapse()),
		RequestedCloseFromViewer: ($) => $.emit(Events.RequestedClose()),
		RequestedFullscreenFromViewer: ($) => $.emit(Events.RequestedFullscreen()),
		CreatedViewerEditor: ($, { editor }) => $.evolve({ editor }).emit(Events.CreatedEditor({ editor })),

		// `handleCommentClick`.
		ClickedViewerComment: ($, { info }) => {
			if ($.props.displayMode !== 'fullscreen') {
				const gutterInfo: GutterItemInfo = {
					lineNumber: info.lineNumber,
					comments: info.comments,
					rect: info.rect,
				}
				return $.evolve({
					pendingCommentAnchor: null,
					selectionRect: null,
					activeGutterInfo: gutterInfo,
					activeThread: activeThreadOf(gutterInfo, $.model.allComments),
				}).run(
					ScheduleGutterInfo.make({ info: null, delayMillis: null }),
					ClearPendingHighlight.make({ editor: $.model.editor }),
				)
			}
			const nonce = $.model.focusNonce + 1
			return $.evolve({
				focusNonce: nonce,
				focusRequest: focusRequestOf(
					nonce,
					info.comments.map((comment) => comment.commentId),
					info.lineNumber,
				),
				activeGutterInfo: null,
				activeThread: null,
			})
		},
		// `handleBlockClick`.
		ClickedViewerBlock: ($, { info }) => {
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
		ChangedViewerGutterItemHover: ($, { info }) =>
			$.run(
				ScheduleGutterInfo.make({
					info,
					// Longer delay on leave to bridge the gap between avatar and card
					delayMillis: info ? HOVER_SHOW_DELAY_MILLIS : HOVER_HIDE_DELAY_MILLIS,
				}),
			),
		// `handleGutterItemClick`.
		ClickedViewerGutterItem: ($, { info }) => {
			if ($.props.displayMode !== 'fullscreen') {
				return $.model
			}
			const nonce = $.model.focusNonce + 1
			return $.evolve({
				focusNonce: nonce,
				focusRequest: focusRequestOf(
					nonce,
					info.comments.map((comment) => comment.commentId),
					info.lineNumber,
				),
				activeGutterInfo: null,
				activeThread: null,
			})
		},
		// `handleCommentBlockHover`.
		ChangedViewerCommentBlockHover: ($, { info }) => {
			if ($.props.displayMode === 'fullscreen') {
				// Fullscreen: highlight comment cards in sidebar
				return $.run(
					WaitBeforeHoverHighlight.make({
						commentIds: info ? info.comments.map((c) => c.commentId) : [],
						delayMillis: info ? HIGHLIGHT_SHOW_DELAY_MILLIS : HIGHLIGHT_HIDE_DELAY_MILLIS,
					}),
				)
			}
			// Non-fullscreen: show hover card (same as gutter hover), with the info in the shape of a gutter item
			return $.run(
				ScheduleGutterInfo.make({
					info: info ? { lineNumber: 0, comments: info.comments, rect: info.rect } : null,
					delayMillis: info ? HOVER_SHOW_DELAY_MILLIS : HOVER_HIDE_DELAY_MILLIS,
				}),
			)
		},

		PickedBulkAction: ($, { action }) => {
			const outcome = commentsBulkActionOutcome(action, {
				artifactFilename: $.props.fileName,
				threads: $.model.bulkThreads,
				userLookup: new Map($.model.userLookup),
			})
			const commands: Command.Command<Component.Noop, never>[] = []
			if (outcome.copy !== undefined) {
				commands.push(CopyCommentText.make({ text: outcome.copy }))
			}
			if (outcome.resolve) {
				commands.push(
					ResolveAllComments.make({ actions: $.model.commentActions, artifactId: $.props.artifactId }),
				)
			}
			return commands.length === 0 ? $.model : $.run(...commands)
		},
		DeletedComment: ($, { commentId }) => $.run(DeleteComment.make({ actions: $.model.commentActions, commentId })),
		EditedComment: ($, { commentId, contentText, contentJson }) =>
			$.run(EditComment.make({ actions: $.model.commentActions, commentId, contentText, contentJson })),
		ResolvedComment: ($, { commentId }) =>
			$.run(SetCommentResolved.make({ actions: $.model.commentActions, commentId, isResolved: true })),
		UnresolvedComment: ($, { commentId }) =>
			$.run(SetCommentResolved.make({ actions: $.model.commentActions, commentId, isResolved: false })),
		// The hover thread's `onCollapse`.
		CollapsedHoverThread: ($) => $.evolve({ activeGutterInfo: null, activeThread: null }),
		// The card keeps itself visible while the mouse is over it.
		EnteredHoverCard: ($) => $.run(ScheduleGutterInfo.make({ info: null, delayMillis: null })),
		LeftHoverCard: ($) => $.run(ScheduleGutterInfo.make({ info: null, delayMillis: HOVER_HIDE_DELAY_MILLIS })),
		// `handleCreateComment` and then the form's own `onCancelHighlight`.
		SubmittedNewComment: ($, { contentText, contentJson, anchor }) =>
			$.evolve({ pendingCommentAnchor: null, selectionRect: null }).run(
				CreateComment.make({
					actions: $.model.commentActions,
					user: $.model.user,
					artifactId: $.props.artifactId,
					taskId: $.props.taskId,
					resourceOwnerUserId: $.props.resourceOwnerUserId,
					contentText,
					contentJson,
					anchor,
				}),
				ClearPendingHighlight.make({ editor: $.model.editor }),
			),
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
			'user-info',
			userInfoStream().pipe(Stream.map((user) => LegacyMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'comment-actions',
			commentActionsStream().pipe(Stream.map((actions) => LegacyMessage.ChangedCommentActions({ actions }))),
		),
	],
	view: (h, model) => {
		const props = h.props
		const { displayMode, artifactId, taskId, resourceOwnerUserId } = props
		const selectionRect = model.selectionRect
		const userId = model.user.userId
		const fullscreen = displayMode === 'fullscreen'

		const containerMount = TrackArtifactContainer({
			displayMode,
			comments: model.allComments,
			editor: model.editor,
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
					case 'Scrolled':
						return LegacyMessage.ScrolledArtifact({ scrollTop: signal.scrollTop })
				}
			}),
		)

		// `commentsBulkActionsMenu` ahead of the caller's own actions.
		const bulkState: CommentsBulkActionsState = {
			threadCount: model.bulkThreads.length,
			canSendToAgent: false,
			canResolveAll: true,
		}
		const actionsMenu = [
			CommentsBulkActionsDropdownView(h, {
				key: 'comments-bulk-actions',
				parent: h.div.class('contents'),
				state: bulkState,
				onPicked: (action) => LegacyMessage.PickedBulkAction({ action }),
			}),
			h.slots.actionsMenu,
		]

		const viewer = (input: { readonly key: string; readonly gutterClickEnabled: boolean }) =>
			ArtifactViewer(h, {
				key: input.key,
				content: props.content,
				fileName: props.fileName,
				imageUrl: props.imageUrl,
				htmlSrcDoc: props.htmlSrcDoc,
				iframeRenderKey: props.iframeRenderKey,
				storageType: props.storageType,
				class: props.class,
				defaultView: props.defaultView,
				tabValue: props.tabValue,
				onTabValueChange: (mode) => LegacyMessage.PickedViewMode({ mode }),
				showResizeHotkeys: props.showResizeHotkeys,
				stickyHeader: props.stickyHeader,
				onExpand: props.canExpand === true ? LegacyMessage.RequestedExpandFromViewer() : undefined,
				onCollapse: props.canCollapse === true ? LegacyMessage.RequestedCollapseFromViewer() : undefined,
				noBorder: props.noBorder,
				onClose: props.canClose === true ? LegacyMessage.RequestedCloseFromViewer() : undefined,
				actionsMenu,
				showHotkeyHints: props.showHotkeyHints,
				onFullscreen: props.canFullscreen === true ? LegacyMessage.RequestedFullscreenFromViewer() : undefined,
				isFullscreen: props.isFullscreen,
				hideHeader: props.hideHeader,
				comments: model.commentData,
				onCommentClick: (info) => LegacyMessage.ClickedViewerComment({ info }),
				onBlockClick: (info) => LegacyMessage.ClickedViewerBlock({ info }),
				onGutterItemHover: (info) => LegacyMessage.ChangedViewerGutterItemHover({ info }),
				onGutterItemClick: input.gutterClickEnabled
					? (info) => LegacyMessage.ClickedViewerGutterItem({ info })
					: undefined,
				onCommentBlockHover: (info) => LegacyMessage.ChangedViewerCommentBlockHover({ info }),
				onEditorCreated: (editor) => LegacyMessage.CreatedViewerEditor({ editor }),
				hideCommentGutter: props.hideCommentGutter,
				compactCommentGutter: props.compactCommentGutter,
				customLanguageRenderers: cloudLanguageRenderersUi,
				children: props.hasSearchBar === true ? h.slots.search : undefined,
				searchEnabled: props.searchEnabled,
				onSearchToggleRequest:
					props.canToggleSearch === true ? LegacyMessage.RequestedSearchToggleFromViewer() : undefined,
				searchQuery: props.searchQuery,
				searchCurrentMatch: props.searchCurrentMatch ?? undefined,
				showDownloadButton: true,
				structuredSearchQuery: props.structuredSearch?.query,
				structuredSearchActiveIndex: props.structuredSearch?.activeIndex,
			})

		// `getMarkdownContextForComment`: reads the editor when "Copy for LLM" is clicked.
		const getMarkdownContextForComment: GetMarkdownContextForComment = (commentId) =>
			markdownContextOf(model.editor, model.allComments, commentId)

		const currentUserDisplayName = model.userLookup.get(userId ?? '')?.displayName

		const thread = (input: {
			readonly key: string
			readonly thread: CommentThreadGroup
			readonly isOutdated?: boolean
			readonly canCollapse?: boolean
		}) =>
			CommentThread(h, {
				key: input.key,
				props: {
					artifactFilename: undefined,
					rootComment: input.thread.root,
					replies: input.thread.replies,
					onReply: (replyToCommentId, contentText, contentJson) => {
						replyToComment(
							{
								actions: model.commentActions,
								user: model.user,
								artifactId,
								taskId,
								resourceOwnerUserId,
							},
							replyToCommentId,
							contentText,
							contentJson,
						)
					},
					canEdit: true,
					canResolve: !input.thread.root.is_resolved,
					canUnresolve: input.thread.root.is_resolved,
					canCollapse: input.canCollapse,
					currentUserId: userId ?? '',
					userLookup: new Map(model.userLookup),
					getMarkdownContextForComment,
					isOutdated: input.isOutdated,
				},
				onEmit: {
					Deleted: ({ commentId }) => LegacyMessage.DeletedComment({ commentId }),
					Edited: ({ commentId, contentText, contentJson }) =>
						LegacyMessage.EditedComment({ commentId, contentText, contentJson }),
					Resolved: ({ commentId }) => LegacyMessage.ResolvedComment({ commentId }),
					Unresolved: ({ commentId }) => LegacyMessage.UnresolvedComment({ commentId }),
					Collapsed: () => LegacyMessage.CollapsedHoverThread(),
					RequestedAppendToAgentInput: () => undefined,
				},
			})

		const newCommentForm = (key: string | undefined) =>
			NewCommentForm(h, {
				key,
				props: {
					artifactId,
					pendingCommentAnchor: model.pendingCommentAnchor ?? undefined,
					canCancelHighlight: true,
					currentUserDisplayName,
				},
				onEmit: {
					Submitted: ({ contentText, contentJson, anchor }) =>
						LegacyMessage.SubmittedNewComment({ contentText, contentJson, anchor }),
					CancelledHighlight: () => LegacyMessage.ClosedNewCommentForm(),
				},
			})

		if (fullscreen) {
			// Compute newCommentY relative to the artifact container's scroll position: measured by the container's mount
			// for the current selection, and the top while it has not measured yet.
			const measured = model.newCommentY
			let newCommentY: number | undefined
			if (selectionRect !== null && measured !== null && measured.forTop === selectionRect.top) {
				newCommentY = measured.y
			} else if (model.pendingCommentAnchor !== null) {
				// Fallback: position at top if we don't have rect info
				newCommentY = 0
			}

			const threadChildren = model.panelThreads.map(
				({ thread: group, isOutdated }) =>
					[
						group.root.id,
						[thread({ key: group.root.id, thread: group, isOutdated, canCollapse: false })],
					] as const,
			)
			const formChildren =
				model.pendingCommentAnchor !== null
					? [[NEW_COMMENT_KEY, [newCommentForm(NEW_COMMENT_KEY)]] as const]
					: []
			const children = new Map([...threadChildren, ...formChildren])

			return ResizablePanelGroup(h, {
				props: {
					orientation: 'horizontal',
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
					ResizableGroupRoot(h, group, { class: 'flex-1 min-h-0' }).children(
						ResizablePanel(h, group, { id: 'artifact' }).children(
							h.div
								.class('h-full overflow-auto')
								.onMount(containerMount)
								.children(
									viewer({
										key: `${artifactId}-${props.tabValue ?? 'rendered'}`,
										gutterClickEnabled: true,
									}),
								),
						),
						ResizableHandle(h, group, { after: 'artifact', withHandle: true }),
						ResizablePanel(h, group, { id: 'comments' }).children(
							h.div
								.class('h-full border-l border-border overflow-auto p-3')
								.onMount(
									TrackCommentPanelContainer({ scrollTop: model.artifactScrollTop }).pipe(
										Mount.map((signal) =>
											LegacyMessage.MeasuredCommentPanelHeight({ height: signal.height }),
										),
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

		return h.div
			.class('relative overflow-x-hidden')
			.onMount(containerMount)
			.children(
				viewer({ key: artifactId, gutterClickEnabled: false }),
				// Interactive thread card — appears on hover, stays while mouse is over it
				activeGutterInfo !== null && activeThread !== null
					? h.div
							.class('fixed z-50')
							.style({
								top: `${activeGutterInfo.rect.top}px`,
								// Position card so its right edge aligns with avatar's right edge (no gap)
								left: `${Math.max(8, activeGutterInfo.rect.right - 384)}px`,
							})
							.on('mouseenter', LegacyMessage.EnteredHoverCard())
							.on('mouseleave', LegacyMessage.LeftHoverCard())
							.children(
								h.div
									.class(
										'w-96 max-h-96 overflow-auto shadow-lg bg-popover rounded-md border border-border outline outline-2 outline-accent',
									)
									.children(thread({ key: 'hover-thread', thread: activeThread, canCollapse: true })),
							)
					: null,
				// Floating new comment form — positioned near the selection
				model.pendingCommentAnchor !== null && selectionRect !== null
					? h.div
							.class('fixed z-50')
							.style({
								top: `${selectionRect.bottom + 8}px`,
								left: `${Math.max(8, selectionRect.left)}px`,
							})
							.children(
								h.div
									.class(
										'bg-popover border border-border rounded-md shadow-lg w-80 outline outline-2 outline-accent',
									)
									.children(newCommentForm(undefined)),
							)
					: null,
			)
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// The boundary
// ---------------------------------------------------------------------------------------------------------------------

const WiredArtifactViewerMessage = UiSchema.TaggedEnum({
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ForwardedViewerEvent: { event: opaque<WiredEvent>() },
})

const forceLegacyViewerOf = (artifactId: string) =>
	!!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId]

/**
 * Narrow default/legacy boundary gate. Markdown artifacts use V2 by default and can opt into V1 for legacy comments. The anonymous
 * shared-artifact route does not pass through this component and is untouched.
 */
export const WiredArtifactViewer = Html.component({
	name: 'WiredArtifactViewer',
	props: WiredArtifactViewerProps,
	model: Schema.Struct({ forceLegacyViewer: Schema.Boolean }),
	message: WiredArtifactViewerMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: ({ props }) => ({ forceLegacyViewer: forceLegacyViewerOf(props.artifactId) }),
	update: {
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ForwardedViewerEvent: ($, { event }) => $.emit(event),
	},
	subscriptions: ({ props }) => [
		Subscription.make('force-legacy-viewer', [props.artifactId], ([artifactId]) =>
			zustandStream(useArtifactViewerStore, (state) => !!state.forceLegacyViewerByArtifactId[artifactId]).pipe(
				Stream.map((forceLegacyViewer) =>
					WiredArtifactViewerMessage.ChangedForceLegacyViewer({ forceLegacyViewer }),
				),
			),
		),
	],
	view: (h, model) => {
		const props: Props = h.props
		const slots = {
			actionsMenu: [
				h.slots.actionsMenu,
				ArtifactViewerVersionToggle(h, {
					key: 'version-toggle',
					props: { artifactId: props.artifactId, fileName: props.fileName },
				}),
			],
			search: h.slots.search,
		}
		const onEmit = (event: WiredEvent) => WiredArtifactViewerMessage.ForwardedViewerEvent({ event })
		if (!model.forceLegacyViewer && isMarkdownFile(props.fileName ?? '')) {
			return WiredReviewArtifactViewer(h, { key: 'review', props, onEmit, slots })
		}
		return WiredLegacyArtifactViewer(h, { key: 'legacy', props, onEmit, slots })
	},
})
