import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import {
	buildNavigableBlocks,
	collectAnchorBlocks,
	createWholeBlockAnchor,
	decideDocumentReviewClick,
	parseAnchorV2,
	setCommentHighlightProjection,
	setPendingHighlight,
	type AnchorPlacement,
	type AnchorV2,
	type CommentHighlightRange,
	type Editor,
	type NavigableBlock,
} from '@humanlayer/ui/artifact-viewer-v2'
import { MarkdownViewerV2 } from '@humanlayer/ui/artifact-viewer-v2/viewer/MarkdownViewerV2.ui'
import { RawArtifactView } from '@humanlayer/ui/artifact-viewer-v2/viewer/RawArtifactView.ui'
import { markdownViewerV2EditorStream } from '@humanlayer/ui/artifact-viewer-v2/viewer/useMarkdownViewerV2Editor.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@humanlayer/ui/components/sheet.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { formatAllThreadsForLlm } from '@humanlayer/ui/lib/comment-utils'
import { isMarkdownFile } from '@humanlayer/ui/lib/file-types'
import { eq } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Check, Copy, MessageSquare, Send, Undo2 } from 'lucide'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import type { ArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { riptideLanguageRenderersUi } from '@/components/markdown-viewer/MarkdownViewerWithTaskArtifact.ui'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import type { MobileArtifactItem } from '@/mobile/components/pure/MobileArtifactSheet.ui'
import { MobileArtifactSheet } from '@/mobile/components/pure/MobileArtifactSheet.ui'
import { MobileCommentComposer } from '@/mobile/components/pure/MobileCommentComposer.ui'
import type { MobileCommentUserInfo } from '@/mobile/components/pure/MobileCommentThread.ui'
import { MobileCommentThread } from '@/mobile/components/pure/MobileCommentThread.ui'
import { isThreadUnread, useCommentSeenStore } from '@/mobile/hooks/commentSeenStore'
import { mobileCommentSeenStream } from '@/mobile/hooks/useMobileTaskComments.ui'

import { createMobileArtifactCommentV2Actions } from './mobile-artifact-comment-v2-actions'
import {
	projectMobileArtifactCommentV2Threads,
	type MobileArtifactCommentV2Projection,
	type MobileArtifactCommentV2Thread as ArtifactCommentThread,
} from './mobile-artifact-comment-v2-threads'

/** Subtle labeled thread action: icon + text on a faint accent wash, no border.
 * `min-h-8!` overrides the sheet's blanket 44px button rule so the visible pill
 * stays compact; the invisible after: overlay keeps the real tap target 44px. */
export const threadActionButtonClass =
	'relative flex min-h-8! shrink-0 items-center gap-1.5 bg-accent/10 px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground active:bg-accent/20 after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-[""]'

export function emptyMobileProjection(): ReturnType<typeof projectMobileArtifactCommentV2Threads> {
	return {
		projection: { threads: [], resolvedThreads: [], highlights: [], rootIds: new Set() },
		threads: [],
	}
}

export function scrollToPlacement(editor: Editor, placement: Extract<AnchorPlacement, { status: 'resolved' }>): void {
	const node = editor.view.nodeDOM(placement.from)
	const directElement = node instanceof HTMLElement ? node : null
	const domAtPos = directElement ? null : editor.view.domAtPos(placement.from).node
	const target =
		directElement ??
		(domAtPos instanceof HTMLElement ? domAtPos : domAtPos instanceof Node ? domAtPos.parentElement : null)
	target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

type SendToSession = (text: string) => 'queued' | 'sent' | false
type ResolvedPlacement = Extract<AnchorPlacement, { status: 'resolved' }>
type SheetMode = 'compose' | 'thread' | 'list'

export const WiredMobileArtifactSheetProps = Schema.Struct({
	isOpen: Schema.Boolean,
	artifacts: opaque<ReadonlyArray<MobileArtifactItem>>(),
	selectedArtifactId: Schema.NullOr(Schema.String),
	selectedArtifactContent: Schema.optional(Schema.String),
	viewMode: opaque<ArtifactViewMode>(),
	// Only the session page wires this: the task page has no session to send to, so the drawer's Send action is hidden there.
	onSendToSession: Schema.optional(opaque<SendToSession>()),
})

export const WiredMobileArtifactSheetEvents = UiSchema.TaggedEnum({
	RequestedOpen: {},
	RequestedClose: {},
	PickedArtifact: { artifactId: Schema.String },
	RequestedCloseArtifact: {},
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
})

const CompositionMessage = UiSchema.TaggedEnum({
	CreatedEditor: { editor: opaque<Editor>() },
	ChangedComments: { comments: opaque<ReadonlyArray<ArtifactComment>>() },
	ChangedArtifactMetadata: {
		taskId: Schema.NullOr(Schema.String),
		resourceOwnerUserId: Schema.NullOr(Schema.String),
	},
	ChangedMembers: { membersMap: opaque<ReadonlyMap<string, OrgMember>>() },
	ChangedUserInfo: { userId: Schema.NullOr(Schema.String), dbOrganizationId: Schema.NullOr(Schema.String) },
	ChangedLastSeen: { lastSeenByThread: opaque<Record<string, number>>() },
	ViewedListThread: { threadId: Schema.String },
	ActivatedDocumentThread: { rootCommentId: Schema.String },
	SelectedBlockToComment: { anchor: opaque<AnchorV2>(), from: Schema.Number, to: Schema.Number },
	ClickedCommentsButton: {},
	UpdatedComposeDraft: { value: Schema.String },
	SubmittedComposeDraft: { contentText: Schema.String },
	ClickedResolveThread: { commentId: Schema.String },
	ClickedUnresolveThread: { commentId: Schema.String },
	ClickedCopyThread: { rootId: Schema.String },
	ClickedSendThread: { rootId: Schema.String },
	RepliedThread: { parentCommentId: Schema.String, contentText: Schema.String },
	EditedThreadComment: { commentId: Schema.String, contentText: Schema.String },
	DeletedThreadComment: { commentId: Schema.String },
	ClickedJumpToBlock: { rootId: Schema.String },
	CompletedCreateRootComment: { commentId: Schema.String },
	CompletedSendThreadToSession: { delivered: Schema.Boolean },
	CompletedScrollToPendingJump: {},
	RequestedArtifactSheetOpenChange: { open: Schema.Boolean },
	PickedArtifact: { artifactId: Schema.String },
	ClickedCloseArtifact: {},
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedCloseCommentDrawer: {},
})
type Message = typeof CompositionMessage.Type
const Message = CompositionMessage

type Props = typeof WiredMobileArtifactSheetProps.Type
type Events = typeof WiredMobileArtifactSheetEvents.Type

const Model = Schema.Struct({
	editor: Schema.NullOr(opaque<Editor>()),
	blocks: opaque<ReadonlyArray<NavigableBlock>>(),
	comments: opaque<ReadonlyArray<ArtifactComment>>(),
	taskId: Schema.NullOr(Schema.String),
	resourceOwnerUserId: Schema.NullOr(Schema.String),
	membersMap: opaque<ReadonlyMap<string, OrgMember>>(),
	userLookup: opaque<Map<string, MobileCommentUserInfo>>(),
	userId: Schema.NullOr(Schema.String),
	dbOrganizationId: Schema.NullOr(Schema.String),
	lastSeenByThread: opaque<Record<string, number>>(),
	projection: opaque<MobileArtifactCommentV2Projection>(),
	// Root ids scrolled into view in list mode: a thread only counts as seen once it has been.
	viewedListThreadIds: Schema.Array(Schema.String),
	// The thread to scroll to once the rendered document is drawn (a jump from the list while the raw view was showing).
	pendingJumpRootId: Schema.NullOr(Schema.String),
	pendingCommentAnchor: Schema.NullOr(opaque<AnchorV2>()),
	composeDraft: Schema.String,
	activeCommentIds: Schema.Array(Schema.String),
	isCommentListOpen: Schema.Boolean,
})
type Model = typeof Model.Type
type Context = Component.Update<Model, Message, Events, Props>
type Step = ReturnType<Context['evolve']>

// ===== Derived state =====

const userLookupOf = (membersMap: ReadonlyMap<string, OrgMember>) => {
	const map = new Map<string, MobileCommentUserInfo>()
	for (const [id, member] of membersMap) {
		map.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
			avatarUrl: member.profilePictureUrl,
		})
	}
	return map
}

const projectionOf = (input: {
	readonly comments: ReadonlyArray<ArtifactComment>
	readonly editor: Editor | null
	readonly userLookup: ReadonlyMap<string, MobileCommentUserInfo>
}): MobileArtifactCommentV2Projection =>
	input.editor
		? projectMobileArtifactCommentV2Threads([...input.comments], input.editor.state.doc, input.userLookup)
		: emptyMobileProjection()

// Which mode the bottom sheet is in (mutually exclusive; the handlers clear the other two whenever one opens). Thread mode keys off the id list (not the resolved threads) so the drawer stays open while a just-created comment's optimistic insert propagates through the live query.
const sheetModeOf = (model: Model): SheetMode | null => {
	if (model.pendingCommentAnchor) {
		return 'compose'
	}
	if (model.activeCommentIds.length > 0) {
		return 'thread'
	}
	return model.isCommentListOpen ? 'list' : null
}

// The thread(s) behind a tapped gutter marker.
const activeThreadsOf = (model: Model): ReadonlyArray<ArtifactCommentThread> => {
	if (model.activeCommentIds.length === 0) {
		return []
	}
	const activeIdSet = new Set(model.activeCommentIds)
	return model.projection.threads.filter((thread) => activeIdSet.has(thread.root.id))
}

// Threads with agent/teammate activity the user hasn't viewed yet.
const unreadRootIdsOf = (model: Model): ReadonlySet<string> => {
	const ids = new Set<string>()
	for (const thread of model.projection.threads) {
		if (isThreadUnread(model.lastSeenByThread, model.userId, thread.root, thread.replies)) {
			ids.add(thread.root.id)
		}
	}
	return ids
}

// Focused threads are fully on screen in thread mode, so they count as seen when the user leaves. List-mode threads are tracked individually by their row's observer.
const seenThreadIdsOf = (model: Model): ReadonlyArray<string> => {
	const focused = sheetModeOf(model) === 'thread' ? activeThreadsOf(model).map((thread) => thread.root.id) : []
	return [...focused, ...model.viewedListThreadIds]
}

const selectedArtifactOf = (props: Props): MobileArtifactItem | undefined =>
	props.selectedArtifactId
		? props.artifacts.find((artifact) => artifact.artifactId === props.selectedArtifactId)
		: undefined

const isCommentingEnabledOf = (model: Model, props: Props): boolean =>
	!!props.selectedArtifactId &&
	!!model.taskId &&
	!!model.resourceOwnerUserId &&
	!!model.dbOrganizationId &&
	!!model.userId

const formatThreads = (model: Model, props: Props, threads: ReadonlyArray<ArtifactCommentThread>) =>
	formatAllThreadsForLlm({
		artifactFilename: selectedArtifactOf(props)?.filename,
		userLookup: model.userLookup,
		threads: threads.map(({ root, replies }) => {
			const anchor = parseAnchorV2(root.anchor_json)
			return {
				markdownContext: anchor
					? {
							previousMarkdown: anchor.start.previousBlockText,
							currentMarkdown: anchor.selectedText,
							nextMarkdown: anchor.end.nextBlockText,
						}
					: null,
				rootComment: {
					id: root.id,
					contentText: root.content_text,
					isResolved: root.is_resolved,
					createdByUserId: root.created_by_user_id,
				},
				replies: replies.map((reply) => ({
					id: reply.id,
					contentText: reply.content_text,
					isResolved: reply.is_resolved,
					createdByUserId: reply.created_by_user_id,
				})),
			}
		}),
	})

// ===== Commands =====

// The comment actions of the sync context (React memoised them on the collection, the API and the confirm function).
const commentActionsOf = () => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null || syncInternal === null) {
		return null
	}
	return createMobileArtifactCommentV2Actions(
		// SAFETY: the sync context's artifact comments collection is built by createArtifactCommentsCollection.
		sync.artifactCommentsCollection as ArtifactCommentsCollection,
		{ comments: readApi().client.comments },
		syncInternal.confirmTx.artifactComments,
	)
}

const RangeSchema = Schema.Struct({ from: Schema.Number, to: Schema.Number })

// `markThreadsSeen`: threads are marked seen when the user LEAVES them, not on open (keeping unread markers visible while reading).
const MarkThreadsSeen = Command.make(
	'app/wiredMobileArtifactSheet/MarkThreadsSeen',
	{ args: { threadIds: Schema.Array(Schema.String) } },
	({ threadIds }) =>
		Effect.sync(() => {
			useCommentSeenStore.getState().markThreadsSeen([...threadIds])
			return Component.noop
		}),
)

// `setPendingHighlight(editor.view, range)`: the range of the block being commented on, or none.
const SetPendingBlockHighlight = Command.make(
	'app/wiredMobileArtifactSheet/SetPendingBlockHighlight',
	{ args: { editor: Schema.NullOr(opaque<Editor>()), range: Schema.NullOr(RangeSchema) } },
	({ editor, range }) =>
		Effect.sync(() => {
			if (editor) {
				setPendingHighlight(editor.view, range)
			}
			return Component.noop
		}),
)

const ShowErrorToast = Command.make(
	'app/wiredMobileArtifactSheet/ShowErrorToast',
	{ args: { message: Schema.String } },
	({ message }) =>
		Effect.sync(() => {
			toast.error(message)
			return Component.noop
		}),
)

const ScrollToThread = Command.make(
	'app/wiredMobileArtifactSheet/ScrollToThread',
	{ args: { editor: opaque<Editor>(), placement: opaque<ResolvedPlacement>() } },
	({ editor, placement }) =>
		Effect.sync(() => {
			scrollToPlacement(editor, placement)
			return Component.noop
		}),
)

const CommentIdentity = {
	artifactId: Schema.String,
	organizationId: Schema.String,
	resourceOwnerUserId: Schema.String,
	taskId: Schema.String,
	createdByUserId: Schema.String,
	contentText: Schema.String,
}

const CreateRootComment = Command.make(
	'app/wiredMobileArtifactSheet/CreateRootComment',
	{ args: { ...CommentIdentity, anchor: opaque<AnchorV2>() } },
	({ anchor, ...identity }) =>
		Effect.sync(() => {
			const actions = commentActionsOf()
			if (actions === null) {
				return Component.noop
			}
			const commentId = uuidv7()
			void actions.createRoot({ id: commentId, ...identity, anchorJson: anchor })
			return Message.CompletedCreateRootComment({ commentId })
		}),
)

const CreateReplyComment = Command.make(
	'app/wiredMobileArtifactSheet/CreateReplyComment',
	{ args: { ...CommentIdentity, rootCommentId: Schema.String } },
	(input) =>
		Effect.sync(() => {
			void commentActionsOf()?.createReply({ id: uuidv7(), ...input })
			return Component.noop
		}),
)

const DeleteComment = Command.make(
	'app/wiredMobileArtifactSheet/DeleteComment',
	{ args: { commentId: Schema.String, memberIds: Schema.optional(Schema.Array(Schema.String)) } },
	({ commentId, memberIds }) =>
		Effect.sync(() => {
			void commentActionsOf()?.deleteComment({ commentId, memberIds: memberIds ? [...memberIds] : undefined })
			return Component.noop
		}),
)

const EditComment = Command.make(
	'app/wiredMobileArtifactSheet/EditComment',
	{ args: { commentId: Schema.String, contentText: Schema.String } },
	({ commentId, contentText }) =>
		Effect.sync(() => {
			void commentActionsOf()?.editComment({ commentId, contentText })
			return Component.noop
		}),
)

const ResolveComment = Command.make(
	'app/wiredMobileArtifactSheet/ResolveComment',
	{ args: { commentId: Schema.String, isResolved: Schema.Boolean } },
	({ commentId, isResolved }) =>
		Effect.sync(() => {
			commentActionsOf()?.resolveComment({ commentId, isResolved })
			return Component.noop
		}),
)

const CopyThreadText = Command.make(
	'app/wiredMobileArtifactSheet/CopyThreadText',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.match({
				onSuccess: () => toast.success('Comments copied', { duration: 2000 }),
				onFailure: () => toast.error('Copy failed'),
			}),
			Effect.as(Component.noop),
		),
)

// Send one thread straight to the session. The send path applies the composer's permission/status guards and reports how it dispatched; a blocked send (already toasted by the hook) reports nothing.
const SendThreadToSession = Command.make(
	'app/wiredMobileArtifactSheet/SendThreadToSession',
	{ args: { text: Schema.String, send: opaque<SendToSession>() } },
	({ text, send }) =>
		Effect.sync(() => {
			const result = send(text)
			if (!result) {
				return Message.CompletedSendThreadToSession({ delivered: false })
			}
			toast.success(result === 'queued' ? 'Queued for agent' : 'Sent to agent', { duration: 3000 })
			return Message.CompletedSendThreadToSession({ delivered: true })
		}),
)

// ===== Mounts =====

// Once a meaningful part of a list row is on screen (half the row, or a 160px slice for rows taller than half the viewport) the thread counts as viewed.
const ObserveListRow = Mount.makeStream(
	'ObserveListRow',
	{ args: { threadId: Schema.String } },
	(node: HTMLElement, { threadId }) =>
		Stream.callback<string>(
			Effect.fnUntraced(function* (queue) {
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const observer = new IntersectionObserver(
							(entries) => {
								for (const entry of entries) {
									if (!entry.isIntersecting) {
										continue
									}
									if (entry.intersectionRatio < 0.5 && entry.intersectionRect.height < 160) {
										continue
									}
									Queue.offerUnsafe(queue, threadId)
									observer.unobserve(entry.target)
								}
							},
							{ threshold: [0.1, 0.25, 0.5] },
						)
						observer.observe(node)
						return observer
					}),
					(observer) => Effect.sync(() => observer.disconnect()),
				)
			}),
		),
)

// `setCommentHighlightProjection` on the editor whenever the highlights, the active threads or the editor change.
const SyncCommentHighlights = Mount.make(
	'SyncCommentHighlights',
	{
		args: {
			editor: Schema.NullOr(opaque<Editor>()),
			highlights: opaque<ReadonlyArray<CommentHighlightRange>>(),
			activeCommentIds: Schema.Array(Schema.String),
		},
	},
	(_node: HTMLElement, _args, changes) =>
		Stream.runForEach(changes, ({ editor, highlights, activeCommentIds }) =>
			Effect.sync(() => {
				if (editor) {
					setCommentHighlightProjection(editor.view, [...highlights], [...activeCommentIds])
				}
			}),
		).pipe(Effect.as(Component.noop)),
)

// Put on the rendered document: once it is drawn, a pending jump scrolls to its thread, and the request is dropped either way.
const ScrollToPendingJump = Mount.makeStream(
	'ScrollToPendingJump',
	{
		args: {
			pendingRootId: Schema.NullOr(Schema.String),
			target: opaque<{ readonly editor: Editor; readonly placement: ResolvedPlacement } | null>(),
		},
	},
	(_node: HTMLElement, _args, changes) =>
		Stream.callback<boolean>(
			Effect.fnUntraced(function* (queue) {
				yield* Stream.runForEach(changes, ({ pendingRootId, target }) =>
					Effect.sync(() => {
						if (pendingRootId === null) {
							return
						}
						if (target !== null) {
							queueMicrotask(() => scrollToPlacement(target.editor, target.placement))
						}
						Queue.offerUnsafe(queue, true)
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

// ===== Update =====

// Marks the threads on screen as seen, drops what the list recorded and clears the pending highlight.
const leaveThreads = ($: Context): Step =>
	$.evolve({ viewedListThreadIds: [] }).run(MarkThreadsSeen.make({ threadIds: seenThreadIdsOf($.model) }))

const clearPendingHighlight = ($: Context, step: Step): Step =>
	step.run(SetPendingBlockHighlight.make({ editor: $.model.editor, range: null }))

// `handleCancelComment`.
const cancelComment = ($: Context): Step =>
	clearPendingHighlight(
		$,
		leaveThreads($).evolve({
			pendingCommentAnchor: null,
			composeDraft: '',
			activeCommentIds: [],
			isCommentListOpen: false,
		}),
	)

const identityOf = ($: Context) => {
	const { model, props } = $
	if (
		!props.selectedArtifactId ||
		!model.taskId ||
		!model.resourceOwnerUserId ||
		!model.dbOrganizationId ||
		!model.userId
	) {
		return null
	}
	return {
		artifactId: props.selectedArtifactId,
		organizationId: model.dbOrganizationId,
		resourceOwnerUserId: model.resourceOwnerUserId,
		taskId: model.taskId,
		createdByUserId: model.userId,
	}
}

const findThread = (model: Model, rootId: string) =>
	model.projection.threads.find((candidate) => candidate.root.id === rootId)

const updatedWithProjection = ($: Context, patch: Partial<Pick<Model, 'comments' | 'editor' | 'userLookup'>>) => {
	const next = { ...$.model, ...patch }
	return { ...patch, projection: projectionOf(next) }
}

const jumpToBlock = ($: Context, rootId: string): Step => {
	const thread = findThread($.model, rootId)
	if (!$.model.editor || !thread || thread.placement.status !== 'resolved') {
		return $.run(ShowErrorToast.make({ message: "Couldn't find that section — the document may have changed" }))
	}
	const cancelled = cancelComment($)
	if ($.props.viewMode !== 'rendered') {
		return cancelled
			.evolve({ pendingJumpRootId: thread.root.id })
			.emit(WiredMobileArtifactSheetEvents.RequestedViewMode({ mode: 'rendered' }))
	}
	return cancelled.run(ScrollToThread.make({ editor: $.model.editor, placement: thread.placement }))
}

const deleteComment = ($: Context, commentId: string): Step => {
	const root = findThread($.model, commentId)
	const deleting = DeleteComment.make({
		commentId,
		memberIds: root ? [root.root.id, ...root.replies.map((reply) => reply.id)] : undefined,
	})
	// Deleting a root removes the whole thread from view. If that was the last thread the focused sheet was showing, close it rather than leave an empty drawer. (List mode keeps its other threads.)
	const activeThreads = activeThreadsOf($.model)
	const closesDrawer =
		$.model.activeCommentIds.length > 0 &&
		activeThreads.some((thread) => thread.root.id === commentId) &&
		activeThreads.every((thread) => thread.root.id === commentId)
	return closesDrawer ? cancelComment($).run(deleting) : $.run(deleting)
}

const createComment = ($: Context, contentText: string): Step => {
	const identity = identityOf($)
	const anchor = $.model.pendingCommentAnchor
	if (identity === null || anchor === null) {
		return $.run(ShowErrorToast.make({ message: 'Comment sync still loading' }))
	}
	return $.run(CreateRootComment.make({ ...identity, contentText, anchor }))
}

const replyToComment = ($: Context, rootCommentId: string, contentText: string): Step => {
	const identity = identityOf($)
	if (identity === null) {
		return $.run(ShowErrorToast.make({ message: 'Comment sync still loading' }))
	}
	return $.run(CreateReplyComment.make({ ...identity, contentText, rootCommentId }))
}

// `handleThreadSend`: from a focused thread the send completes the loop (the drawer closes and the artifact stays open); from the list the drawer stays open so the user can keep working through the remaining threads.
const sendThread = ($: Context, rootId: string): Step => {
	const thread = findThread($.model, rootId)
	const send = $.props.onSendToSession
	if (!send || !thread) {
		return $.evolve({})
	}
	return $.run(SendThreadToSession.make({ text: formatThreads($.model, $.props, [thread]), send }))
}

const copyThread = ($: Context, rootId: string): Step => {
	const thread = findThread($.model, rootId)
	return thread ? $.run(CopyThreadText.make({ text: formatThreads($.model, $.props, [thread]) })) : $.evolve({})
}

const initialModel = (): Model => ({
	editor: null,
	blocks: [],
	comments: [],
	taskId: null,
	resourceOwnerUserId: null,
	membersMap: new Map<string, OrgMember>(),
	userLookup: new Map<string, MobileCommentUserInfo>(),
	userId: null,
	dbOrganizationId: null,
	lastSeenByThread: useCommentSeenStore.getState().lastSeenByThread,
	projection: emptyMobileProjection(),
	viewedListThreadIds: [],
	pendingJumpRootId: null,
	pendingCommentAnchor: null,
	composeDraft: '',
	activeCommentIds: [],
	isCommentListOpen: false,
})

// ===== View =====

// What React's `MobileArtifactCommentDocumentLayer` did on a pointer up over the rendered document: a tap on a comment's highlight opens its thread, a tap on a block (with no text selected) starts a comment on the whole block. Draw it as `MobileArtifactCommentDocumentLayer(h, { editor, blocks, highlights, commentingEnabled, onActivate: (rootCommentId) => msg, onCompose: (anchor, range) => msg }).children(...)`.
export const MobileArtifactCommentDocumentLayer = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly editor: Editor | null
		readonly blocks: ReadonlyArray<NavigableBlock>
		readonly highlights: ReadonlyArray<CommentHighlightRange>
		readonly commentingEnabled: boolean
		readonly onActivate: (rootCommentId: string) => Msg
		readonly onCompose: (anchor: AnchorV2, range: { readonly from: number; readonly to: number }) => Msg
	},
) =>
	h.div.on('pointerup', ({ x, y }) => {
		const { editor } = input
		if (!editor) {
			return undefined
		}
		if (window.getSelection()?.isCollapsed === false) {
			return undefined
		}
		const coords = editor.view.posAtCoords({ left: x, top: y })
		if (!coords) {
			return undefined
		}
		const decision = decideDocumentReviewClick(coords.pos, [...input.blocks], [...input.highlights])
		if (decision.kind === 'activate') {
			return input.onActivate(decision.rootCommentId)
		}
		if (decision.kind !== 'target-block' || !input.commentingEnabled) {
			return undefined
		}
		const anchorBlocks = collectAnchorBlocks(editor.state.doc)
		const blockIndex = anchorBlocks.findIndex((block) => block.pos === decision.block.pos)
		if (blockIndex < 0) {
			return undefined
		}
		const block = anchorBlocks[blockIndex]
		if (block === undefined) {
			return undefined
		}
		return input.onCompose(createWholeBlockAnchor(anchorBlocks, blockIndex), { from: block.pos, to: block.end })
	})

// Subtle labeled thread actions: icon + text on a faint accent wash, no border. Returns the buttons for the thread's `actions` slot.
const ThreadActions = (
	h: Html.H<Message>,
	input: { readonly thread: ArtifactCommentThread; readonly canSend: boolean },
) => {
	const { thread } = input
	const rootId = thread.root.id
	return [
		h.button
			.attr('type', 'button')
			.class(threadActionButtonClass)
			.on(
				'click',
				thread.root.is_resolved
					? Message.ClickedUnresolveThread({ commentId: rootId })
					: Message.ClickedResolveThread({ commentId: rootId }),
			)
			.children(
				thread.root.is_resolved
					? Icon(h, 'Undo2', Undo2, { class: 'size-3.5' })
					: Icon(h, 'Check', Check, { class: 'size-3.5' }),
				thread.root.is_resolved ? 'Unresolve' : 'Resolve',
			),
		h.button
			.attr('type', 'button')
			.class(threadActionButtonClass)
			.on('click', Message.ClickedCopyThread({ rootId }))
			.children(Icon(h, 'Copy', Copy, { class: 'size-3.5' }), 'Copy'),
		input.canSend
			? h.button
					.attr('type', 'button')
					.class(threadActionButtonClass)
					.on('click', Message.ClickedSendThread({ rootId }))
					.children(Icon(h, 'Send', Send, { class: 'size-3.5' }), 'Send to agent')
			: null,
	]
}

const ThreadItem = (
	h: Html.H<Message>,
	input: {
		readonly key: string
		readonly thread: ArtifactCommentThread
		readonly model: Model
		readonly canSend: boolean
		readonly isUnread: boolean
		readonly inList: boolean
		readonly showResolvedBadge: boolean
	},
) => {
	const { thread, model } = input
	return MobileCommentThread(h, {
		key: input.key,
		props: {
			rootComment: thread.root,
			replies: thread.replies,
			currentUserId: model.userId ?? '',
			userLookup: model.userLookup,
			showAnchorContext: input.inList,
			canJumpToBlock: input.inList && thread.placement.status === 'resolved',
			anchorText: thread.anchorText,
			anchorStatus: thread.placement.status,
			isUnread: input.isUnread,
			showResolvedBadge: input.showResolvedBadge,
			hasActions: true,
		},
		onEmit: {
			Replied: ({ parentCommentId, contentText }) => Message.RepliedThread({ parentCommentId, contentText }),
			Edited: ({ commentId, contentText }) => Message.EditedThreadComment({ commentId, contentText }),
			Deleted: ({ commentId }) => Message.DeletedThreadComment({ commentId }),
			RequestedJumpToBlock: () => Message.ClickedJumpToBlock({ rootId: thread.root.id }),
		},
		slots: { actions: ThreadActions(h, { thread, canSend: input.canSend }) },
	})
}

// A list row gets the kanban-card treatment (subtle bg, square corners) so adjacent threads read as separate items.
const ListRow = (h: Html.H<Message>, input: Parameters<typeof ThreadItem>[1]) =>
	h.div
		.key(input.key)
		.attr('data-thread-id', input.thread.root.id)
		.class('bg-accent/5 p-3')
		.onMount(
			ObserveListRow({ threadId: input.thread.root.id }).pipe(
				Mount.map((threadId) => Message.ViewedListThread({ threadId })),
			),
		)
		.children(ThreadItem(h, input))

const sheetDescriptionOf = (mode: SheetMode | null, unresolvedCount: number, resolvedCount: number): string => {
	if (mode === 'compose') {
		return 'Add a comment on the highlighted section'
	}
	if (mode === 'list') {
		return `${unresolvedCount} open and ${resolvedCount} resolved comment threads`
	}
	return 'Comment thread for the highlighted section'
}

// The bottom drawer: compose a comment, read the focused thread(s), or the full list of the artifact's threads.
const CommentDrawer = (h: Html.H<Message>, model: Model, props: Props, mode: SheetMode | null) => {
	const rootThreads = model.projection.threads
	const unresolvedThreads = rootThreads.filter((thread) => !thread.root.is_resolved)
	const resolvedThreads = rootThreads.filter((thread) => thread.root.is_resolved)
	const unreadRootIds = unreadRootIdsOf(model)
	const canSend = !!props.onSendToSession
	const anchor = model.pendingCommentAnchor
	const currentUser = model.userId ? model.userLookup.get(model.userId) : undefined

	const compose = () =>
		anchor && props.selectedArtifactId
			? MobileCommentComposer(h, {
					props: {
						value: model.composeDraft,
						placeholder: 'Add a comment...',
						autoFocus: true,
						authorDisplayName: currentUser?.displayName,
						authorAvatarUrl: currentUser?.avatarUrl,
					},
					onEmit: {
						Changed: ({ value }) => Message.UpdatedComposeDraft({ value }),
						Submitted: ({ contentText }) => Message.SubmittedComposeDraft({ contentText }),
					},
				})
			: null

	const focusedThreads = () =>
		h.div.class('space-y-5').children(
			activeThreadsOf(model).map((thread) =>
				ThreadItem(h, {
					key: `thread-${thread.root.id}`,
					thread,
					model,
					canSend,
					isUnread: unreadRootIds.has(thread.root.id),
					inList: false,
					showResolvedBadge: true,
				}),
			),
		)

	const resolvedGroup = () => [
		// Section divider for the resolved group: the rows below drop their per-thread badge in favor of this header. scale-x keeps the 1px rule ~20% wider than the label without fighting shrink-to-fit percentage sizing.
		h.div
			.key('resolved-divider')
			.class('flex justify-center pt-1')
			.children(
				h.span
					.class('inline-flex flex-col items-center gap-1 text-xs text-[var(--terminal-success)]')
					.children(
						'Resolved',
						h.span
							.class('h-px w-full scale-x-[1.2] bg-[var(--terminal-success)]')
							.attr('aria-hidden', 'true'),
					),
			),
		...resolvedThreads.map((thread) =>
			ListRow(h, {
				key: `list-${thread.root.id}`,
				thread,
				model,
				canSend,
				isUnread: unreadRootIds.has(thread.root.id),
				inList: true,
				showResolvedBadge: false,
			}),
		),
	]

	const list = () =>
		h.div.class('space-y-3').children(
			unresolvedThreads.map((thread) =>
				ListRow(h, {
					key: `list-${thread.root.id}`,
					thread,
					model,
					canSend,
					isUnread: unreadRootIds.has(thread.root.id),
					inList: true,
					showResolvedBadge: true,
				}),
			),
			resolvedThreads.length > 0 ? resolvedGroup() : null,
			rootThreads.length === 0
				? h.p.class('py-6 text-center text-sm text-muted-foreground').children('No comments yet')
				: null,
		)

	return Sheet(h, {
		key: 'comment-drawer',
		props: { open: mode !== null },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => Message.RequestedCloseCommentDrawer(),
		},
		view: (sheet) =>
			SheetContent(h, sheet, {
				side: 'bottom',
				class: 'max-h-[75dvh] gap-0 rounded-none p-0 pb-[calc(env(safe-area-inset-bottom)+var(--keyboard-inset,0px))] [&_.rounded-md]:rounded-none [&_.rounded-sm]:rounded-none [&_button]:min-h-11 [&_button]:min-w-11 [&_textarea]:text-base [&>button]:top-0 [&>button]:right-0 [&>button]:flex [&>button]:items-center [&>button]:justify-center',
				children: [
					SheetHeader(h, { class: mode === 'compose' ? 'px-4 pt-3 pb-1' : 'sr-only' }).children(
						SheetTitle(h, sheet, {
							class:
								mode === 'compose'
									? 'text-center text-xs font-medium tracking-[0.2em] text-muted-foreground'
									: undefined,
						}).children(mode === 'compose' ? 'COMMENT ON ARTIFACT' : 'Comments'),
						SheetDescription(h, sheet, { class: 'sr-only' }).children(
							sheetDescriptionOf(mode, unresolvedThreads.length, resolvedThreads.length),
						),
					),
					h.div
						.class(`overflow-y-auto px-4 pb-3 ${mode === 'compose' ? 'pt-1' : 'pt-11'}`)
						.children(
							compose(),
							mode === 'thread' ? focusedThreads() : null,
							mode === 'list' ? list() : null,
						),
				],
			}) ?? h.text(''),
	})
}

const WiredMobileArtifactSheetComposition = Html.component({
	name: 'WiredMobileArtifactSheetComposition',
	props: WiredMobileArtifactSheetProps,
	model: Model,
	message: CompositionMessage,
	events: WiredMobileArtifactSheetEvents,
}).make({
	init: initialModel,
	update: {
		CreatedEditor: ($, { editor }) =>
			$.evolve({
				editor,
				blocks: buildNavigableBlocks(editor.state.doc, []),
				...updatedWithProjection($, { editor }),
			}),
		ChangedComments: ($, { comments }) => $.evolve(updatedWithProjection($, { comments })),
		ChangedArtifactMetadata: ($, { taskId, resourceOwnerUserId }) => $.evolve({ taskId, resourceOwnerUserId }),
		ChangedMembers: ($, { membersMap }) => {
			const userLookup = userLookupOf(membersMap)
			return $.evolve({ membersMap, ...updatedWithProjection($, { userLookup }) })
		},
		ChangedUserInfo: ($, { userId, dbOrganizationId }) => $.evolve({ userId, dbOrganizationId }),
		ChangedLastSeen: ($, { lastSeenByThread }) => $.evolve({ lastSeenByThread }),
		ViewedListThread: ($, { threadId }) =>
			$.model.viewedListThreadIds.includes(threadId)
				? $.evolve({})
				: $.evolve({ viewedListThreadIds: (ids) => [...ids, threadId] }),
		// `handleCommentClick`.
		ActivatedDocumentThread: ($, { rootCommentId }) =>
			clearPendingHighlight(
				$,
				leaveThreads($).evolve({
					pendingCommentAnchor: null,
					isCommentListOpen: false,
					activeCommentIds: [rootCommentId],
				}),
			),
		// `handleCompose`.
		SelectedBlockToComment: ($, { anchor, from, to }) =>
			$.model.editor
				? leaveThreads($)
						.evolve({ activeCommentIds: [], isCommentListOpen: false, pendingCommentAnchor: anchor })
						.run(SetPendingBlockHighlight.make({ editor: $.model.editor, range: { from, to } }))
				: $.evolve({}),
		// `handleOpenCommentList`.
		ClickedCommentsButton: ($) =>
			clearPendingHighlight(
				$,
				leaveThreads($).evolve({ pendingCommentAnchor: null, activeCommentIds: [], isCommentListOpen: true }),
			),
		UpdatedComposeDraft: ($, { value }) => $.evolve({ composeDraft: value }),
		// `handleCreateComment`.
		SubmittedComposeDraft: ($, { contentText }) => createComment($, contentText),
		// The drawer flips from compose to the new thread (instead of closing) so reply / resolve / send-to-agent are immediately available.
		CompletedCreateRootComment: ($, { commentId }) =>
			clearPendingHighlight(
				$,
				$.evolve({ pendingCommentAnchor: null, composeDraft: '', activeCommentIds: [commentId] }),
			),
		ClickedResolveThread: ($, { commentId }) => $.run(ResolveComment.make({ commentId, isResolved: true })),
		ClickedUnresolveThread: ($, { commentId }) => $.run(ResolveComment.make({ commentId, isResolved: false })),
		ClickedCopyThread: ($, { rootId }) => copyThread($, rootId),
		ClickedSendThread: ($, { rootId }) => sendThread($, rootId),
		CompletedSendThreadToSession: ($, { delivered }) =>
			delivered && sheetModeOf($.model) === 'thread' ? cancelComment($) : $.evolve({}),
		RepliedThread: ($, { parentCommentId, contentText }) => replyToComment($, parentCommentId, contentText),
		EditedThreadComment: ($, { commentId, contentText }) => $.run(EditComment.make({ commentId, contentText })),
		DeletedThreadComment: ($, { commentId }) => deleteComment($, commentId),
		ClickedJumpToBlock: ($, { rootId }) => jumpToBlock($, rootId),
		CompletedScrollToPendingJump: ($) => $.evolve({ pendingJumpRootId: null }),
		RequestedArtifactSheetOpenChange: ($, { open }) =>
			open
				? $.emit(WiredMobileArtifactSheetEvents.RequestedOpen())
				: cancelComment($).emit(WiredMobileArtifactSheetEvents.RequestedClose()),
		PickedArtifact: ($, { artifactId }) => $.emit(WiredMobileArtifactSheetEvents.PickedArtifact({ artifactId })),
		ClickedCloseArtifact: ($) => cancelComment($).emit(WiredMobileArtifactSheetEvents.RequestedCloseArtifact()),
		PickedViewMode: ($, { mode }) => $.emit(WiredMobileArtifactSheetEvents.RequestedViewMode({ mode })),
		RequestedCloseCommentDrawer: ($) => cancelComment($),
	},
	subscriptions: ({ props }) => [
		Subscription.make('editor', [props.selectedArtifactContent ?? ''], ([content]) =>
			markdownViewerV2EditorStream({ content, customLanguageRenderers: riptideLanguageRenderersUi }).pipe(
				Stream.map((editor) => Message.CreatedEditor({ editor })),
			),
		),
		Subscription.make('artifact-metadata', [props.selectedArtifactId], ([artifactId]) =>
			syncLiveQueryStream((q, sync) =>
				artifactId
					? q
							.from({ artifacts: sync.artifactsMetadataCollection })
							.where(({ artifacts: artifact }) => eq(artifact.id, artifactId))
					: undefined,
			).pipe(
				Stream.map((read) =>
					Message.ChangedArtifactMetadata({
						taskId: read.data?.[0]?.task_id ?? null,
						resourceOwnerUserId: read.data?.[0]?.resource_owner_user_id ?? null,
					}),
				),
			),
		),
		Subscription.make('comments', [props.selectedArtifactId], ([artifactId]) =>
			syncLiveQueryStream((q, sync) =>
				artifactId
					? q
							.from({ comments: sync.artifactCommentsCollection })
							.where(({ comments }) => eq(comments.artifact_id, artifactId))
					: undefined,
			).pipe(
				// SAFETY: the comments collection holds ArtifactComment rows.
				Stream.map((read) => Message.ChangedComments({ comments: (read.data ?? []) as ArtifactComment[] })),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map(({ membersMap }) => Message.ChangedMembers({ membersMap }))),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(
				Stream.map(({ userId, dbOrganizationId }) =>
					Message.ChangedUserInfo({ userId: userId ?? null, dbOrganizationId: dbOrganizationId ?? null }),
				),
			),
		),
		Subscription.make(
			'comment-seen',
			mobileCommentSeenStream().pipe(
				Stream.map((lastSeenByThread) => Message.ChangedLastSeen({ lastSeenByThread })),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		const selectedArtifact = selectedArtifactOf(props)
		const viewMode = props.viewMode
		const markdownFile = isMarkdownFile(selectedArtifact?.filename ?? '')
		const rootThreads = model.projection.threads
		const unresolvedCount = rootThreads.filter((thread) => !thread.root.is_resolved).length
		const unreadCount = unreadRootIdsOf(model).size
		const mode = sheetModeOf(model)

		const jumpThread = model.pendingJumpRootId === null ? undefined : findThread(model, model.pendingJumpRootId)
		const jumpTarget =
			model.editor && jumpThread?.placement.status === 'resolved'
				? { editor: model.editor, placement: jumpThread.placement }
				: null

		const renderedDocument = () =>
			MobileArtifactCommentDocumentLayer(h, {
				editor: model.editor,
				blocks: model.blocks,
				highlights: model.projection.projection.highlights,
				commentingEnabled: isCommentingEnabledOf(model, props),
				onActivate: (rootCommentId) => Message.ActivatedDocumentThread({ rootCommentId }),
				onCompose: (anchor, range) =>
					Message.SelectedBlockToComment({ anchor, from: range.from, to: range.to }),
			}).children(
				h.div
					.class('min-h-full')
					.onMount(
						ScrollToPendingJump({
							pendingRootId: model.pendingJumpRootId,
							target: model.pendingJumpRootId === null ? null : jumpTarget,
						}).pipe(Mount.map(() => Message.CompletedScrollToPendingJump())),
					)
					.children(
						h.span.attr('hidden', '').onMount(
							SyncCommentHighlights({
								editor: model.editor,
								highlights: model.projection.projection.highlights,
								activeCommentIds: model.activeCommentIds,
							}),
						),
						MarkdownViewerV2(h, { editor: model.editor }),
					),
			)

		const viewer = (artifact: MobileArtifactItem, content: string) => {
			if (markdownFile && viewMode === 'rendered') {
				return renderedDocument()
			}
			if (markdownFile) {
				return RawArtifactView(h, { content, fileName: artifact.filename })
			}
			return ArtifactViewer(h, {
				key: 'wired-artifact-viewer',
				content,
				fileName: artifact.filename,
				noBorder: true,
				hideHeader: true,
				showHotkeyHints: false,
				hideCommentGutter: true,
				tabValue: viewMode,
				onTabValueChange: (mode) => Message.PickedViewMode({ mode }),
				customLanguageRenderers: riptideLanguageRenderersUi,
			})
		}

		// Header count reflects only OPEN threads; the button stays visible while any threads exist (even all-resolved) so the list remains reachable.
		const headerAccessory =
			selectedArtifact && rootThreads.length > 0
				? h.button
						.attr('type', 'button')
						.on('click', Message.ClickedCommentsButton())
						.class(
							'flex h-11 shrink-0 items-center gap-1.5 px-2 text-xs text-muted-foreground transition-colors hover:text-foreground',
						)
						.attr(
							'aria-label',
							unreadCount > 0
								? `View comments (${unresolvedCount} open, ${unreadCount} with new activity)`
								: `View comments (${unresolvedCount} open)`,
						)
						.children(
							Icon(h, 'MessageSquare', MessageSquare, { class: 'h-4 w-4' }),
							unresolvedCount > 0 ? `${unresolvedCount}` : null,
							unreadCount > 0
								? h.span.class('size-1.5 bg-[var(--terminal-accent)]').attr('aria-hidden', 'true')
								: null,
						)
				: undefined

		const artifactViewerSlot =
			selectedArtifact && props.selectedArtifactContent !== undefined
				? [viewer(selectedArtifact, props.selectedArtifactContent), CommentDrawer(h, model, props, mode)]
				: undefined

		return MobileArtifactSheet(h, {
			isOpen: props.isOpen,
			onOpenChange: (open) => Message.RequestedArtifactSheetOpenChange({ open }),
			artifacts: props.artifacts,
			selectedArtifactId: props.selectedArtifactId,
			selectedArtifactContent: props.selectedArtifactContent,
			onArtifactSelect: (artifactId) => Message.PickedArtifact({ artifactId }),
			onArtifactClose: Message.ClickedCloseArtifact(),
			artifactViewerSlot,
			headerAccessory,
			viewMode,
			onViewModeChange: (mode) => Message.PickedViewMode({ mode }),
		})
	},
})

// React's `WiredMobileArtifactSheet` keyed its composition by the artifact and its content, so a new document starts a new
// editor and a fresh drawer. This outer component does the same: it only forwards what the composition emits.
export const WiredMobileArtifactSheet = Html.component({
	name: 'WiredMobileArtifactSheet',
	props: WiredMobileArtifactSheetProps,
	model: Schema.Struct({}),
	message: WiredMobileArtifactSheetEvents,
	events: WiredMobileArtifactSheetEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedOpen: ($) => $.emit(WiredMobileArtifactSheetEvents.RequestedOpen()),
		RequestedClose: ($) => $.emit(WiredMobileArtifactSheetEvents.RequestedClose()),
		PickedArtifact: ($, { artifactId }) => $.emit(WiredMobileArtifactSheetEvents.PickedArtifact({ artifactId })),
		RequestedCloseArtifact: ($) => $.emit(WiredMobileArtifactSheetEvents.RequestedCloseArtifact()),
		RequestedViewMode: ($, { mode }) => $.emit(WiredMobileArtifactSheetEvents.RequestedViewMode({ mode })),
	},
	view: (h) =>
		WiredMobileArtifactSheetComposition(h, {
			key: `${h.props.selectedArtifactId ?? 'list'}:${h.props.selectedArtifactContent ?? ''}`,
			props: h.props,
			onEmit: {
				RequestedOpen: () => WiredMobileArtifactSheetEvents.RequestedOpen(),
				RequestedClose: () => WiredMobileArtifactSheetEvents.RequestedClose(),
				PickedArtifact: ({ artifactId }) => WiredMobileArtifactSheetEvents.PickedArtifact({ artifactId }),
				RequestedCloseArtifact: () => WiredMobileArtifactSheetEvents.RequestedCloseArtifact(),
				RequestedViewMode: ({ mode }) => WiredMobileArtifactSheetEvents.RequestedViewMode({ mode }),
			},
		}),
})
