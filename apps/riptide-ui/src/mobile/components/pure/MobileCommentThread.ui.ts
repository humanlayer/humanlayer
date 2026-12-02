import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { AgentAvatarStack } from '@humanlayer/ui/components/agent-avatar-stack.ui'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { MarkdownRenderer } from '@humanlayer/ui/components/markdown-renderer.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '@humanlayer/ui/hooks/use-draft-field.ui'
import { formatRelativeTime, getInitials } from '@humanlayer/ui/lib/comment-utils'
import { draftSessionStorageKeys } from '@humanlayer/ui/lib/draft-session-storage-keys'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ArrowUpRight, Pencil, Trash2 } from 'lucide'

import { MobileCommentComposer } from './MobileCommentComposer.ui'

export interface MobileCommentUserInfo {
	displayName?: string
	avatarUrl?: string
}

// Text action button with a >=44px tap target (mobile), used for edit-mode Save/Cancel.
const actionButtonClass =
	'flex min-h-11 items-center px-2 text-xs text-muted-foreground hover:text-foreground active:bg-accent/10 transition-colors'

// Icon action button with a 44px tap target (mobile); same icons as desktop's CommentCard.
const iconButtonClass =
	'flex min-h-11 min-w-11 items-center justify-center text-muted-foreground hover:text-foreground active:bg-accent/10 transition-colors'

export const MobileCommentRowProps = Schema.Struct({
	comment: opaque<ArtifactComment>(),
	isReply: Schema.optional(Schema.Boolean),
	isUnread: Schema.optional(Schema.Boolean),
	showResolvedBadge: Schema.optional(Schema.Boolean),
	currentUserId: Schema.String,
	userLookup: Schema.optional(opaque<ReadonlyMap<string, MobileCommentUserInfo>>()),
})

export const MobileCommentRowEvents = UiSchema.TaggedEnum({
	Edited: { commentId: Schema.String, contentText: Schema.String },
	Deleted: { commentId: Schema.String },
})

const MobileCommentRowMessage = UiSchema.TaggedEnum({
	ClickedEdit: {},
	ClickedDelete: {},
	ClickedCancelEdit: {},
	UpdatedEditValue: { value: Schema.String },
	RequestedSubmitEdit: {},
})

// Focus the edit textarea when it mounts, cursor at end.
export const FocusEditTextareaAtEnd = Mount.make('FocusEditTextareaAtEnd', {}, (element: HTMLTextAreaElement) =>
	Effect.sync(() => {
		element.focus()
		const length = element.value.length
		element.setSelectionRange(length, length)
	}).pipe(Effect.as(Component.noop)),
)

const editKeyMessage = ({
	key,
	meta,
	ctrl,
}: {
	readonly key: string
	readonly meta: boolean
	readonly ctrl: boolean
}) => (key === 'Enter' && (meta || ctrl) ? MobileCommentRowMessage.RequestedSubmitEdit() : undefined)

export const MobileCommentRow = Html.component({
	name: 'MobileCommentRow',
	props: MobileCommentRowProps,
	model: Schema.Struct({
		isEditing: Schema.Boolean,
		editValue: Schema.String,
		isConfirmingDelete: Schema.Boolean,
	}),
	message: MobileCommentRowMessage,
	events: MobileCommentRowEvents,
}).make({
	init: () => ({ isEditing: false, editValue: '', isConfirmingDelete: false }),
	update: {
		ClickedEdit: ($) =>
			$.evolve({ editValue: $.props.comment.content_text, isConfirmingDelete: false, isEditing: true }),
		ClickedDelete: ($) =>
			$.model.isConfirmingDelete
				? $.evolve({ isConfirmingDelete: false }).emit(
						MobileCommentRowEvents.Deleted({ commentId: $.props.comment.id }),
					)
				: $.evolve({ isConfirmingDelete: true }),
		ClickedCancelEdit: ($) => $.evolve({ isEditing: false }),
		UpdatedEditValue: ($, { value }) => $.evolve({ editValue: value }),
		RequestedSubmitEdit: ($) => {
			const trimmed = $.model.editValue.trim()
			const next = $.evolve({ isEditing: false })
			return trimmed && trimmed !== $.props.comment.content_text
				? next.emit(MobileCommentRowEvents.Edited({ commentId: $.props.comment.id, contentText: trimmed }))
				: next
		},
	},
	view: (h, model) => {
		const {
			comment,
			isReply = false,
			isUnread = false,
			showResolvedBadge = true,
			currentUserId,
			userLookup,
		} = h.props
		const { isEditing, editValue, isConfirmingDelete } = model

		const author = userLookup?.get(comment.created_by_user_id)
		const displayName = author?.displayName ?? comment.created_by_user_id
		// Agent comments carry the driving user's id: attribute them inline ("Anna's agent") since mobile has no hover tooltip.
		const authorLabel = comment.created_by_agent ? `${displayName}'s agent` : displayName
		const isOwn = comment.created_by_user_id === currentUserId && !comment.created_by_agent

		return h.div.class('py-1.5').children(
			// Name row: identity on the left, own-comment actions (edit, delete) on the right. Negative margins keep the 44px targets from inflating the row height.
			h.div.class('flex items-center justify-between gap-2').children(
				h.div.class('flex min-w-0 items-center gap-2').children(
					comment.created_by_agent
						? AgentAvatarStack(h, {
								authorDisplayName: author?.displayName,
								authorAvatarUrl: author?.avatarUrl,
								authorFallbackId: comment.created_by_user_id,
								avatarClass: 'size-5',
								withTooltip: false,
							})
						: Avatar(h, {
								props: { src: author?.avatarUrl ?? '' },
								view: (avatar) =>
									AvatarRoot(h, avatar, { class: 'size-5 shrink-0' }).children(
										AvatarImage(h, avatar, {
											alt: displayName,
											class: 'absolute inset-0 object-cover',
										}),
										AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(
											getInitials(displayName),
										),
									),
							}),
					h.span.class('truncate text-sm font-medium').children(authorLabel),
					h.span
						.class('shrink-0 text-xs text-muted-foreground')
						.children(formatRelativeTime(comment.created_at)),
					!isReply &&
						showResolvedBadge &&
						comment.is_resolved &&
						h.span.class('shrink-0 text-xs text-[var(--terminal-success)]').children('resolved'),
					!isReply &&
						isUnread &&
						h.span
							.class('size-1.5 shrink-0 bg-[var(--terminal-accent)]')
							.attr('aria-label', 'New activity'),
				),
				isOwn &&
					!isEditing &&
					h.div.class('-my-3 -mr-3.5 flex shrink-0 items-center').children(
						h.button
							.attr('type', 'button')
							.class(iconButtonClass)
							.on('click', MobileCommentRowMessage.ClickedEdit())
							.attr('aria-label', 'Edit comment')
							.children(Icon(h, 'Pencil', Pencil, { class: 'h-3.5 w-3.5' })),
						h.button
							.attr('type', 'button')
							.class(cn(iconButtonClass, isConfirmingDelete && 'text-destructive'))
							.on('click', MobileCommentRowMessage.ClickedDelete())
							.attr('aria-label', isConfirmingDelete ? 'Tap again to confirm delete' : 'Delete comment')
							.children(
								Icon(h, 'Trash2', Trash2, { class: 'h-3.5 w-3.5' }),
								isConfirmingDelete && h.span.class('ml-1 text-xs').children('confirm?'),
							),
					),
			),
			// Body aligned under the name column, Notion-style
			h.div.class('pl-7').children(
				isEditing
					? h.div
							.key('edit')
							.class('pt-1')
							.children(
								h.textarea
									.value(editValue)
									.attr('rows', '2')
									.attr('aria-label', 'Edit comment')
									.class(
										'field-sizing-content min-h-11 w-full resize-none border-0 bg-muted/40 px-2 py-1.5 text-base placeholder:text-muted-foreground/40 focus:outline-none',
									)
									.on('input', ({ value }) => MobileCommentRowMessage.UpdatedEditValue({ value }))
									.on('keydown', editKeyMessage, { preventDefault: true })
									.onMount(FocusEditTextareaAtEnd()),
								h.div
									.class('-ml-2 flex items-center')
									.children(
										h.button
											.attr('type', 'button')
											.class(cn(actionButtonClass, 'text-accent'))
											.on('click', MobileCommentRowMessage.RequestedSubmitEdit())
											.children('Save'),
										h.button
											.attr('type', 'button')
											.class(actionButtonClass)
											.on('click', MobileCommentRowMessage.ClickedCancelEdit())
											.children('Cancel'),
									),
							)
					: h.div
							.key('view')
							.class('text-sm [&_.prose-terminal]:pb-0')
							.children(MarkdownRenderer(h, { props: { content: comment.content_text } })),
			),
		)
	},
})

export const MobileCommentThreadProps = Schema.Struct({
	rootComment: opaque<ArtifactComment>(),
	replies: opaque<ReadonlyArray<ArtifactComment>>(),
	currentUserId: Schema.String,
	userLookup: Schema.optional(opaque<ReadonlyMap<string, MobileCommentUserInfo>>()),
	/** Show the anchored block text above the thread (for list views where the commented section isn't visible/highlighted on screen). */
	showAnchorContext: Schema.optional(Schema.Boolean),
	/** React's `onJumpToBlock !== undefined`: with `showAnchorContext`, the anchored quote becomes a tap target that sends `RequestedJumpToBlock`. */
	canJumpToBlock: Schema.optional(Schema.Boolean),
	/** V2 anchor quote shown in list mode. Empty atom anchors use a generated label. */
	anchorText: Schema.optional(Schema.String),
	/** Whether the V2 anchor still resolves against the current document. */
	anchorStatus: Schema.optional(Schema.Literals(['resolved', 'outdated'])),
	/** Thread has activity from the agent or another user that the current user hasn't viewed yet: renders an accent marker on the root row. */
	isUnread: Schema.optional(Schema.Boolean),
	/** Inline "resolved" badge on the root row. Off in the all-comments list, where resolved threads are already grouped under a section header. */
	showResolvedBadge: Schema.optional(Schema.Boolean),
	/** Whether the `actions` slot has content: its wrapper is drawn only then. */
	hasActions: Schema.optional(Schema.Boolean),
	className: Schema.optional(Schema.String),
})

export const MobileCommentThreadEvents = UiSchema.TaggedEnum({
	Replied: { parentCommentId: Schema.String, contentText: Schema.String },
	Edited: { commentId: Schema.String, contentText: Schema.String },
	Deleted: { commentId: Schema.String },
	RequestedJumpToBlock: {},
})

const MobileCommentThreadMessage = UiSchema.TaggedEnum({
	ChangedStoredDraft: { value: Schema.String },
	ChangedReplyComposer: { value: Schema.String },
	SubmittedReplyComposer: { contentText: Schema.String },
	ClickedAnchor: {},
	EditedComment: { commentId: Schema.String, contentText: Schema.String },
	DeletedComment: { commentId: Schema.String },
})

const WriteReplyDraft = Command.make(
	'app/mobile-comment-thread/WriteReplyDraft',
	{ args: { key: Schema.String, value: Schema.String } },
	({ key, value }) =>
		Effect.sync(() => {
			writeDraftField(key, value)
			return Component.noop
		}),
)

export const ClearReplyDraft = Command.make(
	'app/mobile-comment-thread/ClearReplyDraft',
	{ args: { key: Schema.String } },
	({ key }) =>
		Effect.sync(() => {
			clearDraftField(key)
			return Component.noop
		}),
)

// Mobile-native comment thread, Notion-style: flat rows (no card border, no separators), avatars aligned in one column, body text indented under the name, and a single-row reply composer at the bottom. Comment-level actions (edit/delete own) sit in each row's name line; thread-level actions (resolve, copy, send to agent) come in through the `actions` slot.
// Draw it as `MobileCommentThread(h, { key: rootComment.id, props: { rootComment, replies, currentUserId, userLookup, hasActions }, onEmit: { Replied, Edited, Deleted, RequestedJumpToBlock }, slots: { actions } })`.
// The per-thread sessionStorage draft is the one desktop uses, so an in-progress reply survives the drawer closing or a reload.
export const MobileCommentThread = Html.component({
	name: 'MobileCommentThread',
	props: MobileCommentThreadProps,
	model: Schema.Struct({ draft: Schema.String }),
	message: MobileCommentThreadMessage,
	events: MobileCommentThreadEvents,
	slots: ['actions'],
	restore: false,
}).make({
	init: ({ props }) => ({ draft: readDraft(draftSessionStorageKeys.reply(props.rootComment.id)) }),
	update: {
		ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
		ChangedReplyComposer: ($, { value }) =>
			$.evolve({ draft: value.trim() === '' ? '' : value }).run(
				WriteReplyDraft.make({ key: draftSessionStorageKeys.reply($.props.rootComment.id), value }),
			),
		SubmittedReplyComposer: ($, { contentText }) =>
			$.evolve({ draft: '' })
				.run(ClearReplyDraft.make({ key: draftSessionStorageKeys.reply($.props.rootComment.id) }))
				.emit(MobileCommentThreadEvents.Replied({ parentCommentId: $.props.rootComment.id, contentText })),
		ClickedAnchor: ($) => $.emit(MobileCommentThreadEvents.RequestedJumpToBlock()),
		EditedComment: ($, { commentId, contentText }) =>
			$.emit(MobileCommentThreadEvents.Edited({ commentId, contentText })),
		DeletedComment: ($, { commentId }) => $.emit(MobileCommentThreadEvents.Deleted({ commentId })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('stored-draft', [draftSessionStorageKeys.reply(props.rootComment.id)], ([key]) =>
			draftFieldStream(key).pipe(Stream.map((value) => MobileCommentThreadMessage.ChangedStoredDraft({ value }))),
		),
	],
	view: (h, model) => {
		const {
			rootComment,
			replies,
			currentUserId,
			userLookup,
			showAnchorContext = false,
			canJumpToBlock = false,
			anchorText,
			anchorStatus = 'resolved',
			isUnread = false,
			showResolvedBadge = true,
			hasActions = false,
			className,
		} = h.props
		const currentUser = userLookup?.get(currentUserId)

		const rowEvents = {
			Edited: ({ commentId, contentText }: { readonly commentId: string; readonly contentText: string }) =>
				MobileCommentThreadMessage.EditedComment({ commentId, contentText }),
			Deleted: ({ commentId }: { readonly commentId: string }) =>
				MobileCommentThreadMessage.DeletedComment({ commentId }),
		}

		// Anchored block text: only for list views, where the commented section isn't already visible on screen behind the drawer. With a jump handler the whole quote is the tap target.
		const anchor =
			showAnchorContext && anchorText
				? canJumpToBlock && anchorStatus === 'resolved'
					? h.button
							.attr('type', 'button')
							.on('click', MobileCommentThreadMessage.ClickedAnchor())
							.attr('aria-label', 'Jump to the commented section')
							.class(
								'mb-1 flex w-full items-start gap-2 border-l-2 border-accent/80 pl-3 text-left transition-colors active:bg-accent/10',
							)
							.children(
								h.span
									.class(
										'line-clamp-2 min-w-0 flex-1 whitespace-pre-line font-mono text-sm text-muted-foreground',
									)
									.children(anchorText),
								Icon(h, 'ArrowUpRight', ArrowUpRight, {
									class: 'mt-0.5 size-3.5 shrink-0 text-muted-foreground',
								}),
							)
					: h.div
							.class(
								'mb-1 line-clamp-2 whitespace-pre-line border-l-2 border-accent/80 pl-3 font-mono text-sm text-muted-foreground',
							)
							.children(anchorText)
				: undefined

		return h.div.class(className).children(
			anchor,
			showAnchorContext &&
				anchorStatus === 'outdated' &&
				h.p.class('mb-1 pl-3 text-xs text-[var(--terminal-warning)]').children('Outdated'),
			MobileCommentRow(h, {
				key: rootComment.id,
				props: { comment: rootComment, isUnread, showResolvedBadge, currentUserId, userLookup },
				onEmit: rowEvents,
			}),
			replies.map((reply) =>
				MobileCommentRow(h, {
					key: reply.id,
					props: { comment: reply, isReply: true, currentUserId, userLookup },
					onEmit: rowEvents,
				}),
			),
			// Thread-level actions sit at the end of the conversation, before the reply field.
			hasActions && h.div.class('flex flex-wrap items-center justify-end gap-2 py-1.5').children(h.slots.actions),
			MobileCommentComposer(h, {
				props: {
					value: model.draft,
					placeholder: 'Reply...',
					authorDisplayName: currentUser?.displayName,
					authorAvatarUrl: currentUser?.avatarUrl,
				},
				onEmit: {
					Changed: ({ value }) => MobileCommentThreadMessage.ChangedReplyComposer({ value }),
					Submitted: ({ contentText }) => MobileCommentThreadMessage.SubmittedReplyComposer({ contentText }),
				},
			}),
		)
	},
})
