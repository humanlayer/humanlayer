import { Command, Component, Mount, type Renderer, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import {
	type ArtifactCommentDeleteRequest,
	type ArtifactCommentEditInput,
	type ArtifactCommentFocusState,
	collectDismissedThreads,
	type CommentVisibility,
	type DismissingThread,
	isArtifactCommentRootActive,
	type ProjectedCommentThread,
	readCommentVisibilityPreference,
	revealDeepLinkTarget,
	useArtifactCommentFocusStore,
	visibilityRevealing,
	visibleThreads,
	writeCommentVisibilityPreference,
} from '@humanlayer/ui/artifact-viewer-v2'
import { ArtifactCommentDeleteDialog } from '@humanlayer/ui/artifact-viewer-v2/comments/ArtifactCommentDeleteDialog.ui'
import { ArtifactCommentRailComposition } from '@humanlayer/ui/artifact-viewer-v2/comments/ArtifactCommentRailComposition.ui'
import { commentVisibilityPreferenceStream } from '@humanlayer/ui/artifact-viewer-v2/comments/comment-visibility-preference.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import type { ArtifactReviewDelivery } from '../ArtifactViewerV2.ui'
import { ArtifactThreadDelivery } from '../delivery/ArtifactThreadDelivery.ui'
import type { RailDeepLinkReveal } from '../useCommentDeepLink.ui'

type SubmitReply = (rootCommentId: string, contentText: string) => Promise<boolean>
type EditComment = (input: ArtifactCommentEditInput) => unknown
type DeleteComment = (input: { commentId: string; memberIds?: string[] }) => unknown
type DeleteTriggerRef = Renderer.Ref<HTMLButtonElement>

const CommentVisibilitySchema = Schema.Literals(['open', 'resolved', 'all'])

export const ArtifactCommentRailProps = Schema.Struct({
	artifactId: Schema.String,
	fileName: Schema.String,
	/** Null: no per-thread delivery. */
	delivery: Schema.NullOr(opaque<ArtifactReviewDelivery>()),
	threads: opaque<ProjectedCommentThread[]>(),
	resolvedThreads: opaque<ProjectedCommentThread[]>(),
	/** Set on the rail's `<aside>`: what React's `railRef` was. */
	railRef: Schema.optional(opaque<Renderer.Ref<HTMLElement>>()),
	replyComposerRootId: Schema.NullOr(Schema.String),
	/** Undefined: read-only, no reply controls. */
	submitReply: Schema.optional(opaque<SubmitReply>()),
	/** False: no resolve controls (React: `resolveThread` undefined). */
	canResolveThread: Schema.Boolean,
	/** False: no reopen controls, and resolved threads take replies directly (React: `reopenThread` undefined). */
	canReopenThread: Schema.Boolean,
	currentUserDisplayName: Schema.optional(Schema.String),
	currentUserAvatarUrl: Schema.optional(Schema.String),
	currentUserId: Schema.optional(Schema.String),
	editComment: Schema.optional(opaque<EditComment>()),
	deleteComment: Schema.optional(opaque<DeleteComment>()),
	canModeratePublicComments: Schema.optional(Schema.Boolean),
	/** True: unverified identities can be inspected (React: `onInspectGuestIdentity` given). */
	canInspectGuestIdentity: Schema.optional(Schema.Boolean),
	deepLinkReveal: Schema.NullOr(opaque<RailDeepLinkReveal>()),
})

// Every callback of the React rail, as an event.
export const ArtifactCommentRailEvents = UiSchema.TaggedEnum({
	RequestedActivateThread: { rootId: Schema.String, reveal: Schema.Literals(['rail', 'document']) },
	HoveredThread: { rootId: Schema.NullOr(Schema.String) },
	RequestedOpenReplyComposer: { rootId: Schema.String },
	RequestedCloseReplyComposer: {},
	RequestedResolveThread: { rootId: Schema.String },
	RequestedReopenThread: { rootId: Schema.String },
	RequestedInspectGuestIdentity: { commentId: Schema.String },
	// `onDeepLinkRevealApplied`.
	AppliedDeepLinkReveal: {},
	RequestedCopyThreadLink: { rootId: Schema.String },
})

const ArtifactCommentRailMessage = UiSchema.TaggedEnum({
	ChangedStoredVisibility: { visibility: CommentVisibilitySchema },
	ChangedFocus: { focus: opaque<ArtifactCommentFocusState>() },
	SettledVisibleThreads: {},
	SettledDismissal: { rootId: Schema.String },
	PickedVisibility: { visibility: CommentVisibilitySchema },
	RequestedActivateThreadInRail: { rootId: Schema.String, reveal: Schema.Literals(['rail', 'document']) },
	HoveredThreadInRail: { rootId: Schema.NullOr(Schema.String) },
	RequestedOpenReplyComposerInRail: { rootId: Schema.String },
	RequestedCloseReplyComposerInRail: {},
	RequestedResolveThreadInRail: { rootId: Schema.String },
	RequestedReopenThreadInRail: { rootId: Schema.String },
	RequestedInspectGuestIdentityInRail: { commentId: Schema.String },
	RequestedCopyThreadLinkInRail: { rootId: Schema.String },
	RequestedDeleteInRail: { request: opaque<ArtifactCommentDeleteRequest>(), triggerRef: opaque<DeleteTriggerRef>() },
	ConfirmedDelete: {},
	RequestedCloseDeleteDialog: {},
	SucceededDeleteComment: {},
	FailedDeleteComment: {},
	AppliedDeepLinkRevealInRail: {},
})
interface PreviousVisible {
	readonly key: string
	readonly threads: readonly ProjectedCommentThread[]
}

type Props = typeof ArtifactCommentRailProps.Type

interface ModelState {
	readonly storedVisibility: CommentVisibility
	readonly focus: ArtifactCommentFocusState
	readonly previousVisible: PreviousVisible
	readonly dismissing: DismissingThread[]
	readonly deleteTarget: ArtifactCommentDeleteRequest | null
	readonly deletePending: boolean
	readonly deleteError: string | null
	readonly deleteTrigger: DeleteTriggerRef | null
}

const silent = () => Component.noop

// A pending reveal shows its target's bucket in the same commit.
const visibilityOf = (props: Props, stored: CommentVisibility): CommentVisibility =>
	props.deepLinkReveal ? visibilityRevealing(stored, props.deepLinkReveal.visibility) : stored

const visibleKeyOf = (shown: readonly ProjectedCommentThread[]): string =>
	shown.map((thread) => thread.root.id).join('\n')

// What React derived in render with `previousVisible` and `dismissing`: when the visible list changed, the threads that were
// resolved out of it keep drawing while their dismissal animation plays. The view draws this at once; `SettledVisibleThreads`
// then stores it.
const dismissalOf = (props: Props, model: ModelState) => {
	const visibility = visibilityOf(props, model.storedVisibility)
	const shown = visibleThreads(props.threads, props.resolvedThreads, visibility)
	const key = visibleKeyOf(shown)
	if (model.previousVisible.key === key) {
		return { visibility, shown, previousVisible: model.previousVisible, dismissing: model.dismissing }
	}
	const visibleRootIds = new Set(shown.map((thread) => thread.root.id))
	const resolvedRootIds = new Set(props.resolvedThreads.map((thread) => thread.root.id))
	const dismissed = collectDismissedThreads(model.previousVisible.threads, visibleRootIds, resolvedRootIds)
	return {
		visibility,
		shown,
		previousVisible: { key, threads: shown },
		// Hiding the open feed (Resolved only) is filtering, not resolution.
		dismissing:
			visibility === 'resolved'
				? []
				: [
						...model.dismissing.filter((entry) => !visibleRootIds.has(entry.thread.root.id)),
						...dismissed.filter(
							(entry) =>
								!model.dismissing.some((existing) => existing.thread.root.id === entry.thread.root.id),
						),
					],
	}
}

const WriteCommentVisibility = Command.make(
	'app/artifactViewerV2/WriteCommentVisibility',
	{ args: { artifactId: Schema.String, visibility: CommentVisibilitySchema } },
	({ artifactId, visibility }) =>
		Effect.sync(() => {
			writeCommentVisibilityPreference(artifactId, visibility)
		}).pipe(Effect.as(Component.noop)),
)

// `await deleteComment(...)`: a rejection (or a throw) is the failure the dialog shows.
const DeleteCommentCommand = Command.make(
	'app/artifactViewerV2/DeleteComment',
	{
		args: {
			deleteComment: opaque<DeleteComment>(),
			commentId: Schema.String,
			memberIds: Schema.Array(Schema.String),
		},
	},
	({ deleteComment, commentId, memberIds }) =>
		Effect.tryPromise(async () => {
			await deleteComment({ commentId, memberIds: [...memberIds] })
		}).pipe(
			Effect.match({
				onSuccess: () => ArtifactCommentRailMessage.SucceededDeleteComment(),
				onFailure: () => ArtifactCommentRailMessage.FailedDeleteComment(),
			}),
		),
)

// The sentinel React kept in the footer with a callback ref: it brings the reveal's target card into view.
const ApplyDeepLinkReveal = Mount.make(
	'ApplyArtifactCommentDeepLinkReveal',
	{ args: { reveal: opaque<RailDeepLinkReveal>() } },
	(node: HTMLElement, { reveal }) =>
		Effect.sync(() => {
			const rail = node.closest('.artifact-viewer-v2-review-rail')
			const rootCard = rail?.querySelector(`[data-thread-root-id="${CSS.escape(reveal.rootId)}"]`)
			const replyCard = reveal.replyId
				? rootCard?.querySelector(`[data-comment-reply-id="${CSS.escape(reveal.replyId)}"]`)
				: null
			const target = replyCard ?? rootCard
			if (target instanceof HTMLElement) {
				revealDeepLinkTarget(target)
			}
			return ArtifactCommentRailMessage.AppliedDeepLinkRevealInRail()
		}),
)

const ArtifactCommentRailModel = Schema.Struct({
	storedVisibility: CommentVisibilitySchema,
	focus: opaque<ArtifactCommentFocusState>(),
	previousVisible: opaque<PreviousVisible>(),
	dismissing: opaque<DismissingThread[]>(),
	deleteTarget: Schema.NullOr(opaque<ArtifactCommentDeleteRequest>()),
	deletePending: Schema.Boolean,
	deleteError: Schema.NullOr(Schema.String),
	deleteTrigger: Schema.NullOr(opaque<DeleteTriggerRef>()),
})

/**
 * Capability adapter over the shared comment rail composition, for signed-in and share-link reviews. Draw it as
 * `ArtifactCommentRail(h, { props, onEmit: { RequestedActivateThread, HoveredThread, ... }, slots: { children } })`.
 * `children` (React's) is the slot drawn under the visibility toggle. A callback of the React rail is the event of the same
 * name, and one whose presence turned a control on is a boolean prop (`canResolveThread`, `canReopenThread`,
 * `canInspectGuestIdentity`). `railRef` is an `Html.ref(name, 'aside')` the caller reads, not a mutable object.
 */
export const ArtifactCommentRail = Html.component({
	name: 'ArtifactCommentRail',
	props: ArtifactCommentRailProps,
	model: ArtifactCommentRailModel,
	message: ArtifactCommentRailMessage,
	events: ArtifactCommentRailEvents,
	slots: ['children'],
	restore: false,
}).make({
	init: ({ props }) => {
		const storedVisibility = readCommentVisibilityPreference(props.artifactId)
		const shown = visibleThreads(props.threads, props.resolvedThreads, visibilityOf(props, storedVisibility))
		return {
			storedVisibility,
			focus: useArtifactCommentFocusStore.getState(),
			previousVisible: { key: visibleKeyOf(shown), threads: shown },
			dismissing: [],
			deleteTarget: null,
			deletePending: false,
			deleteError: null,
			deleteTrigger: null,
		}
	},
	update: {
		ChangedStoredVisibility: ($, { visibility }) => $.evolve({ storedVisibility: visibility }),
		ChangedFocus: ($, { focus }) => $.evolve({ focus }),
		SettledVisibleThreads: ($) => {
			const { previousVisible, dismissing } = dismissalOf($.props, $.model)
			return $.evolve({ previousVisible, dismissing })
		},
		SettledDismissal: ($, { rootId }) => {
			const { previousVisible, dismissing } = dismissalOf($.props, $.model)
			return $.evolve({
				previousVisible,
				dismissing: dismissing.filter((entry) => entry.thread.root.id !== rootId),
			})
		},
		PickedVisibility: ($, { visibility }) =>
			$.evolve({ storedVisibility: visibility }).run(
				WriteCommentVisibility.make({ artifactId: $.props.artifactId, visibility }),
			),
		RequestedActivateThreadInRail: ($, { rootId, reveal }) =>
			$.emit(ArtifactCommentRailEvents.RequestedActivateThread({ rootId, reveal })),
		HoveredThreadInRail: ($, { rootId }) => $.emit(ArtifactCommentRailEvents.HoveredThread({ rootId })),
		RequestedOpenReplyComposerInRail: ($, { rootId }) =>
			$.emit(ArtifactCommentRailEvents.RequestedOpenReplyComposer({ rootId })),
		RequestedCloseReplyComposerInRail: ($) => $.emit(ArtifactCommentRailEvents.RequestedCloseReplyComposer()),
		RequestedResolveThreadInRail: ($, { rootId }) =>
			$.emit(ArtifactCommentRailEvents.RequestedResolveThread({ rootId })),
		RequestedReopenThreadInRail: ($, { rootId }) =>
			$.emit(ArtifactCommentRailEvents.RequestedReopenThread({ rootId })),
		RequestedInspectGuestIdentityInRail: ($, { commentId }) =>
			$.emit(ArtifactCommentRailEvents.RequestedInspectGuestIdentity({ commentId })),
		RequestedCopyThreadLinkInRail: ($, { rootId }) =>
			$.emit(ArtifactCommentRailEvents.RequestedCopyThreadLink({ rootId })),
		RequestedDeleteInRail: ($, { request, triggerRef }) =>
			$.evolve({ deleteTrigger: triggerRef, deleteError: null, deleteTarget: request }),
		ConfirmedDelete: ($) => {
			const { deleteTarget, deletePending } = $.model
			const { deleteComment } = $.props
			if (!deleteTarget || deletePending || !deleteComment) {
				return $.model
			}
			return $.evolve({ deletePending: true, deleteError: null }).run(
				DeleteCommentCommand.make({
					deleteComment,
					commentId: deleteTarget.commentId,
					memberIds: deleteTarget.memberIds,
				}),
			)
		},
		RequestedCloseDeleteDialog: ($) => {
			if ($.model.deletePending) {
				return $.model
			}
			const closed = $.evolve({ deleteTarget: null, deleteError: null })
			// Radix returned focus to the menu trigger that asked for the delete.
			return $.model.deleteTrigger === null
				? closed
				: closed.run(HtmlCommand.focus($.model.deleteTrigger, silent))
		},
		SucceededDeleteComment: ($) => {
			const closed = $.evolve({ deleteTarget: null, deletePending: false })
			return $.model.deleteTrigger === null
				? closed
				: closed.run(HtmlCommand.focus($.model.deleteTrigger, silent))
		},
		FailedDeleteComment: ($) =>
			$.evolve({
				deleteError: `Failed to delete ${$.model.deleteTarget?.target === 'root' ? 'thread' : 'reply'}. Try again.`,
				deletePending: false,
			}),
		AppliedDeepLinkRevealInRail: ($) => {
			// Remembering the revealed filter re-renders the rail before the caller clears the reveal.
			const visibility = visibilityOf($.props, $.model.storedVisibility)
			const applied = $.emit(ArtifactCommentRailEvents.AppliedDeepLinkReveal())
			if (visibility === $.model.storedVisibility) {
				return applied
			}
			return applied
				.evolve({ storedVisibility: visibility })
				.run(WriteCommentVisibility.make({ artifactId: $.props.artifactId, visibility }))
		},
	},
	subscriptions: ({ props, model }) => {
		const shown = visibleThreads(props.threads, props.resolvedThreads, visibilityOf(props, model.storedVisibility))
		return [
			Subscription.make('comment-visibility', [props.artifactId], ([artifactId]) =>
				commentVisibilityPreferenceStream(artifactId).pipe(
					Stream.map((visibility) => ArtifactCommentRailMessage.ChangedStoredVisibility({ visibility })),
				),
			),
			Subscription.make(
				'comment-focus',
				zustandStream(useArtifactCommentFocusStore).pipe(
					Stream.map((focus) => ArtifactCommentRailMessage.ChangedFocus({ focus })),
				),
			),
			Subscription.make('visible-threads', [visibleKeyOf(shown)], () =>
				Stream.make(ArtifactCommentRailMessage.SettledVisibleThreads()),
			),
			model.deleteTarget !== null &&
				Subscription.make(
					'delete-dialog-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_COMMENT_DELETE_DIALOG,
						rootScopeDisabled: true,
						componentName: 'ArtifactCommentDeleteDialog',
					}),
				),
		]
	},
	view: (h, model) => {
		const {
			artifactId,
			fileName,
			delivery,
			threads,
			resolvedThreads,
			railRef,
			replyComposerRootId,
			submitReply,
			currentUserId,
			deleteComment,
			canModeratePublicComments = false,
			deepLinkReveal,
		} = h.props
		const { visibility, dismissing } = dismissalOf(h.props, model)
		const { deleteTarget } = model
		return ArtifactCommentRailComposition(h, {
			children: [h.slots.children],
			threads,
			resolvedThreads,
			visibility,
			onVisibilityChange: (next) => ArtifactCommentRailMessage.PickedVisibility({ visibility: next }),
			railRef,
			replyComposerRootId,
			openReplyComposer: (rootId) => ArtifactCommentRailMessage.RequestedOpenReplyComposerInRail({ rootId }),
			closeReplyComposer: () => ArtifactCommentRailMessage.RequestedCloseReplyComposerInRail(),
			submitReply,
			canReplyToResolved: !h.props.canReopenThread,
			currentUserDisplayName: h.props.currentUserDisplayName,
			currentUserAvatarUrl: h.props.currentUserAvatarUrl,
			currentUserId,
			editComment: h.props.editComment,
			canDeleteComment: ({ createdByUserId, createdByAgent, createdViaPublicShare }) =>
				!!deleteComment &&
				((createdByUserId === currentUserId && !createdByAgent) ||
					(createdViaPublicShare && canModeratePublicComments)),
			onRequestDelete: (request, triggerRef) =>
				ArtifactCommentRailMessage.RequestedDeleteInRail({ request, triggerRef }),
			onInspectGuestIdentity: h.props.canInspectGuestIdentity
				? (commentId) => ArtifactCommentRailMessage.RequestedInspectGuestIdentityInRail({ commentId })
				: undefined,
			isThreadActive: (rootId) => isArtifactCommentRootActive(model.focus, rootId),
			activateThread: (rootId, options) =>
				ArtifactCommentRailMessage.RequestedActivateThreadInRail({ rootId, reveal: options.reveal }),
			hoverThread: (rootId) => ArtifactCommentRailMessage.HoveredThreadInRail({ rootId }),
			resolveThread: h.props.canResolveThread
				? (rootId) => ArtifactCommentRailMessage.RequestedResolveThreadInRail({ rootId })
				: undefined,
			reopenThread: h.props.canReopenThread
				? (rootId) => ArtifactCommentRailMessage.RequestedReopenThreadInRail({ rootId })
				: undefined,
			copyThreadLink: (rootId) => ArtifactCommentRailMessage.RequestedCopyThreadLinkInRail({ rootId }),
			renderDeliveryControl: delivery
				? (thread) =>
						ArtifactThreadDelivery(h, {
							key: thread.root.id,
							props: { artifactId, fileName, delivery, thread },
						})
				: undefined,
			dismissingThreads: dismissing,
			onDismissalSettled: (rootId) => ArtifactCommentRailMessage.SettledDismissal({ rootId }),
			footer: [
				deepLinkReveal
					? h.span
							.key(`reveal-${deepLinkReveal.nonce}`)
							.attr('hidden', '')
							.onMount(ApplyDeepLinkReveal({ reveal: deepLinkReveal }))
					: null,
				ArtifactCommentDeleteDialog(h, {
					props: {
						open: deleteTarget !== null,
						target: deleteTarget?.target ?? 'reply',
						replyCount: deleteTarget?.replyCount,
						pending: model.deletePending,
						error: model.deleteError,
						hotkeyScope: HOTKEY_SCOPES.ARTIFACT_COMMENT_DELETE_DIALOG,
					},
					onEmit: {
						Confirmed: () => ArtifactCommentRailMessage.ConfirmedDelete(),
						RequestedClose: () => ArtifactCommentRailMessage.RequestedCloseDeleteDialog(),
					},
				}),
			],
		})
	},
})
