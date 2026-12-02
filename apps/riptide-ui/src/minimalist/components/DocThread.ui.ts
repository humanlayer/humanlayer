import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { clearDraftField, readDraft, writeDraftField } from '@humanlayer/ui/hooks/use-draft-field.ui'
import { draftSessionStorageKeys } from '@humanlayer/ui/lib/draft-session-storage-keys'
import { Effect, Schema, Stream } from 'effect'
import { Check, ChevronDown, ChevronRight, MoreHorizontal, RotateCcw } from 'lucide'
import { toast } from 'sonner'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { type Thread, commentsMessage } from '@/minimalist/lib/artifact-comments'
import { hasDraft } from '@/minimalist/lib/comment-drafts.shared'
import { sessionOf, sessionStream } from '@/minimalist/lib/data.ui'
import { formatAge, plural, toMs } from '@/minimalist/lib/format'
import type { CommentPerson } from '@/minimalist/lib/people'
import { askAgentEffect } from '@/minimalist/lib/send.ui'
import { isBusy } from '@/minimalist/lib/status'
import type { PanelFocus } from '@/minimalist/lib/thread-panel.ui'
import { ScrollOnce } from '@/minimalist/lib/thread-panel.ui'
import {
	commentAuthorOf,
	commentPersonOf,
	docCommentScopeOf,
	editDocComment,
	removeDocComment,
	replyDocComment,
	resolveSentDocComments,
	setDocCommentResolved,
} from '@/minimalist/lib/use-doc-comments.ui'

import { Byline } from './Avatar.ui'
import { Menu, MenuItem } from './Menu.ui'

/** Saving fails at once only before the account has loaded; the box stays open with the text. */
export const UNSAVED_COMMENT = 'Could not save the comment. Your account is still loading; try again in a moment.'

/** What the thread card needs to know about the document it sits in. */
export type DocContext = {
	task: Pick<Task, 'id' | 'resource_owner_user_id'>
	artifactId: string
	fileName: string
	/** Where "Send to the agent" posts the thread. */
	sessionId: string | null
}

type SessionRead = Stream.Success<ReturnType<typeof sessionStream>>

const BoxOpen = Schema.NullOr(Schema.Literals(['opened', 'restored']))
type BoxOpen = typeof BoxOpen.Type

const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const NO_MEMBERS: OrgMembersState = { membersMap: new Map(), isLoading: true }

const silent = () => Component.noop

// The draft under `key`, or '' when there is none or storage is blocked.
const draftOf = (key: string): string => {
	try {
		return readDraft(key)
	} catch {
		return ''
	}
}

// An edit that matches the comment is no draft; text that is only whitespace is none either.
export const storeCommentDraft = (key: string, text: string, initial: string) => {
	if (text === initial) {
		clearDraftField(key)
	} else {
		writeDraftField(key, text)
	}
}

export const StoreCommentDraft = Command.make(
	'app/minimalist/StoreCommentDraft',
	{ args: { key: Schema.String, text: Schema.String, initial: Schema.String } },
	({ key, text, initial }) =>
		Effect.sync(() => {
			storeCommentDraft(key, text, initial)
			return silent()
		}),
)

// Saving clears the draft; Discard throws it away. The box's owner runs this once a save worked.
export const ClearCommentDraft = Command.make(
	'app/minimalist/ClearCommentDraft',
	{ args: { key: Schema.String } },
	({ key }) =>
		Effect.sync(() => {
			clearDraftField(key)
			return silent()
		}),
)

// You opened the box to type in it: it takes focus, with the caret at the end of any text (editing adds to a comment),
// and scrolls up far enough if it opened below the fold.
export const OpenCommentBox = Mount.make('OpenCommentBox', {}, (box: HTMLDivElement) =>
	Effect.sync(() => {
		const field = box.querySelector('textarea')
		field?.focus({ preventScroll: true })
		field?.setSelectionRange(field.value.length, field.value.length)
		box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
	}).pipe(Effect.as(silent())),
)

// -- A comment being written -----------------------------------------------------------------------------------------

export const CommentBoxProps = Schema.Struct({
	placeholder: Schema.String,
	// The save button's label.
	action: Schema.String,
	// The selected words the comment is about.
	quote: Schema.optional(Schema.NullOr(Schema.String)),
	// Where the unsent text is kept; one of `draftSessionStorageKeys`.
	draftKey: Schema.String,
	// The comment being edited, when there is no draft of the edit.
	initial: Schema.optional(Schema.String),
	// Take focus on opening. Off for a box reopened from a draft, so the page doesn't jump to it.
	focus: Schema.optional(Schema.Boolean),
})
export type CommentBoxProps = typeof CommentBoxProps.Type

export const CommentBoxEvents = UiSchema.TaggedEnum({
	RequestedSave: { text: Schema.String },
	RequestedClose: {},
})

export const CommentBoxMessage = UiSchema.TaggedEnum({
	UpdatedText: { text: Schema.String },
	PressedEscape: {},
	RequestedSave: {},
	ClickedDiscard: {},
})

/**
 * A comment being written. Its text is kept as a draft under `draftKey`, so it survives a reload, a route change or a
 * closed panel: Escape closes the box and keeps the draft, Discard throws it away. Save asks the owner to save the
 * trimmed text (`RequestedSave`) and leaves the box as it is: the owner closes it, and clears the draft with
 * `ClearCommentDraft` once the save worked; a save that failed keeps the box and its text.
 *   CommentBox(h, { props: { placeholder, action, draftKey }, onEmit: { RequestedSave: ({ text }) => ..., RequestedClose: () => ... } })
 */
export const CommentBox = Html.component({
	name: 'DocCommentBox',
	props: CommentBoxProps,
	model: Schema.Struct({ text: Schema.String }),
	message: CommentBoxMessage,
	events: CommentBoxEvents,
	restore: false,
}).make({
	// Seeded once; after that the box owns its text, so emptying the field doesn't bring the comment back.
	init: ({ props }) => ({ text: draftOf(props.draftKey) || (props.initial ?? '') }),
	update: {
		UpdatedText: ($, { text }) =>
			$.evolve({ text }).run(
				StoreCommentDraft.make({ key: $.props.draftKey, text, initial: $.props.initial ?? '' }),
			),
		PressedEscape: ($) => $.emit(CommentBoxEvents.RequestedClose()),
		RequestedSave: ($) => {
			const text = $.model.text.trim()
			return text ? $.emit(CommentBoxEvents.RequestedSave({ text })) : $.model
		},
		ClickedDiscard: ($) =>
			$.run(ClearCommentDraft.make({ key: $.props.draftKey })).emit(CommentBoxEvents.RequestedClose()),
	},
	view: (h, { text }) => {
		const { placeholder, action, quote, initial = '', focus = true } = h.props
		const changed = text.trim() !== '' && text !== initial
		const box = h.div.class('acompose')
		return (focus ? box.onMount(OpenCommentBox()) : box).children(
			quote ? h.blockquote.class('aquote').children(quote) : null,
			h.textarea
				.attr('rows', '2')
				.attr('placeholder', placeholder)
				.value(text)
				.on('input', ({ value }) => CommentBoxMessage.UpdatedText({ text: value }))
				.on(
					'keydown',
					({ key, meta, ctrl }) => {
						if (key === 'Escape') {
							return CommentBoxMessage.PressedEscape()
						}
						return key === 'Enter' && (meta || ctrl) ? CommentBoxMessage.RequestedSave() : undefined
					},
					{ preventDefault: true },
				),
			h.div.class('acts').children(
				h.button
					.attrs({
						type: 'button',
						title: changed ? 'Close and throw away what you wrote' : undefined,
					})
					.class('btn ghost')
					.on('click', CommentBoxMessage.ClickedDiscard())
					.children(changed ? 'Discard' : 'Cancel'),
				h.button
					.attrs({ type: 'button' })
					.class('btn primary')
					.disabled(!text.trim())
					.on('click', CommentBoxMessage.RequestedSave())
					.children(action, ' ', h.span.class('kbd inv').children('⌘⏎')),
			),
		)
	},
})

// -- One comment -----------------------------------------------------------------------------------------------------

const CommentRowProps = Schema.Struct({
	comment: opaque<ArtifactComment>(),
	person: opaque<CommentPerson>(),
	// Whether its menu offers to send the thread to the agent: the first comment of a thread with a session.
	canSend: Schema.Boolean,
})

const CommentRowEvents = UiSchema.TaggedEnum({ RequestedSend: {} })

const CommentRowMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: opaque<UserInfoState>() },
	ClickedMore: {},
	RequestedCloseMenu: {},
	ClickedSend: {},
	ClickedEdit: {},
	ClickedDelete: {},
	RequestedSaveEdit: { text: Schema.String },
	RequestedCloseEdit: {},
})

const EditComment = Command.make(
	'app/minimalist/EditDocComment',
	{ args: { commentId: Schema.String, text: Schema.String } },
	({ commentId, text }) => editDocComment(commentId, text).pipe(Effect.as(silent())),
)

const RemoveComment = Command.make(
	'app/minimalist/RemoveDocComment',
	{ args: { comment: opaque<ArtifactComment>() } },
	({ comment }) => removeDocComment(comment).pipe(Effect.as(silent())),
)

const isMine = (comment: ArtifactComment, userId: string | undefined) =>
	!comment.created_by_agent && comment.created_by_user_id === userId

/** One comment. Its menu sends the thread to the agent, and edits or deletes your own comment. */
const CommentRow = Html.component({
	name: 'DocCommentRow',
	props: CommentRowProps,
	model: Schema.Struct({
		menuOpen: Schema.Boolean,
		editing: BoxOpen,
		userId: Schema.UndefinedOr(Schema.String),
		// An edit you started before a reload or route change opens again with its text, once your account is known.
		seeded: Schema.Boolean,
	}),
	message: CommentRowMessage,
	events: CommentRowEvents,
	restore: false,
}).make({
	init: () => ({ menuOpen: false, editing: null, userId: undefined, seeded: false }),
	update: {
		ChangedUser: ($, { user }) => {
			const { userId } = user
			if (!userId || $.model.seeded) {
				return $.evolve({ userId })
			}
			const { comment } = $.props
			const restored =
				$.model.editing === null &&
				isMine(comment, userId) &&
				hasDraft(draftSessionStorageKeys.edit(comment.id))
			return $.evolve({ userId, seeded: true, editing: restored ? 'restored' : $.model.editing })
		},
		ClickedMore: ($) => $.evolve({ menuOpen: true }),
		RequestedCloseMenu: ($) => $.evolve({ menuOpen: false }),
		ClickedSend: ($) => $.evolve({ menuOpen: false }).emit(CommentRowEvents.RequestedSend()),
		ClickedEdit: ($) => $.evolve({ menuOpen: false, editing: 'opened' }),
		ClickedDelete: ($) => $.evolve({ menuOpen: false }).run(RemoveComment.make({ comment: $.props.comment })),
		RequestedSaveEdit: ($, { text }) => {
			const { comment } = $.props
			const saved = $.evolve({ editing: null }).run(
				ClearCommentDraft.make({ key: draftSessionStorageKeys.edit(comment.id) }),
			)
			return text === comment.content_text ? saved : saved.run(EditComment.make({ commentId: comment.id, text }))
		},
		RequestedCloseEdit: ($) => $.evolve({ editing: null }),
	},
	subscriptions: () => [
		Subscription.make('user', userInfoStream().pipe(Stream.map((user) => CommentRowMessage.ChangedUser({ user })))),
	],
	view: (h, { menuOpen, editing, userId }) => {
		const { comment, person, canSend } = h.props
		const mine = isMine(comment, userId)
		const anchorId = h.id('more')
		const editDraft = draftSessionStorageKeys.edit(comment.id)
		return h.div.class('acomment').children(
			h.div.class('who').children(
				Byline(h, person),
				h.span.class('muted').children(formatAge(toMs(comment.created_at))),
				h.span.class('sp'),
				canSend || mine
					? h.button
							.attrs({
								type: 'button',
								id: anchorId,
								title: 'More',
								'aria-label': 'More actions for this comment',
								'aria-expanded': String(menuOpen),
							})
							.class('iconbtn amore')
							.on('click', CommentRowMessage.ClickedMore())
							.children(Icon(h, 'MoreHorizontal', MoreHorizontal, { class: 'i sm', strokeWidth: 1.6 }))
					: null,
				Menu(h, {
					props: { anchorId, open: menuOpen, placement: 'below-end', width: 220 },
					onEmit: { RequestedClose: () => CommentRowMessage.RequestedCloseMenu() },
					slots: {
						body: [
							canSend
								? MenuItem(h, {
										label: 'Send to the agent',
										detail: 'Just this thread, then resolve it',
										onSelect: CommentRowMessage.ClickedSend(),
									}).key('send')
								: null,
							mine
								? MenuItem(h, { label: 'Edit', onSelect: CommentRowMessage.ClickedEdit() }).key('edit')
								: null,
							mine
								? MenuItem(h, {
										label: 'Delete',
										detail: canSend ? 'Deletes the replies too' : undefined,
										onSelect: CommentRowMessage.ClickedDelete(),
									}).key('delete')
								: null,
						],
					},
				}),
			),
			editing
				? CommentBox(h, {
						props: {
							placeholder: 'Comment',
							action: 'Save',
							draftKey: editDraft,
							focus: editing === 'opened',
							initial: comment.content_text,
						},
						onEmit: {
							RequestedSave: ({ text }) => CommentRowMessage.RequestedSaveEdit({ text }),
							RequestedClose: () => CommentRowMessage.RequestedCloseEdit(),
						},
					})
				: h.div.class('what').children(comment.content_text),
		)
	},
})

// -- An open thread --------------------------------------------------------------------------------------------------

export const ThreadCardProps = Schema.Struct({
	thread: opaque<Thread>(),
	doc: opaque<DocContext>(),
	focus: Schema.optional(opaque<PanelFocus>()),
})
export type ThreadCardProps = typeof ThreadCardProps.Type

export const ThreadCardMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: opaque<UserInfoState>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedSession: { read: opaque<SessionRead>() },
	ClickedReply: {},
	ClickedResolve: {},
	RequestedSaveReply: { text: Schema.String },
	RequestedCloseReply: {},
	SettledReply: {},
	RequestedSendThread: {},
	SettledSend: {},
})

export const ReplyToThread = Command.make(
	'app/minimalist/ReplyToThread',
	{
		args: {
			user: opaque<UserInfoState>(),
			task: opaque<DocContext['task']>(),
			artifactId: Schema.String,
			rootId: Schema.String,
			text: Schema.String,
		},
	},
	({ user, task, artifactId, rootId, text }) =>
		replyDocComment(docCommentScopeOf(user, task), { artifactId, rootId, text }).pipe(
			Effect.map((saved) => {
				if (saved) {
					return ThreadCardMessage.SettledReply()
				}
				// Saving fails at once only before the account has loaded; the box stays open with the text.
				toast(UNSAVED_COMMENT)
				return silent()
			}),
		),
)

export const ResolveThread = Command.make(
	'app/minimalist/ResolveThread',
	{ args: { rootId: Schema.String, resolved: Schema.Boolean } },
	({ rootId, resolved }) => setDocCommentResolved(rootId, resolved).pipe(Effect.as(silent())),
)

export const SendThread = Command.make(
	'app/minimalist/SendThreadToAgent',
	{
		args: {
			sessionId: Schema.NullOr(Schema.String),
			text: Schema.String,
			running: Schema.Boolean,
			artifactId: Schema.String,
			rootId: Schema.String,
		},
	},
	({ sessionId, text, running, artifactId, rootId }) =>
		askAgentEffect({
			sessionId,
			text,
			running,
			toast: {
				sent: 'Sent the comment to the agent',
				queued: 'Comment queued. It sends when the agent finishes.',
				failed: 'Could not send the comment. It is still here.',
			},
		}).pipe(
			Effect.tap((sent) => (sent ? resolveSentDocComments(artifactId, [rootId]) : Effect.void)),
			Effect.as(ThreadCardMessage.SettledSend()),
		),
)

const runningOf = (read: SessionRead): boolean => {
	const session = sessionOf(read)
	return session ? isBusy(session.status) : false
}

/**
 * An open thread: its comments, then Reply and Resolve. Your own comments can be edited or deleted. Toasts go through
 * Sonner, which `SonnerToastBridge` forwards to the minimalist toast.
 *   ThreadCard(h, { key: thread.root.id, props: { thread, doc, focus } })
 */
export const ThreadCard = Html.component({
	name: 'DocThreadCard',
	props: ThreadCardProps,
	model: Schema.Struct({
		// A reply you started before a reload or route change opens again with its text.
		replying: BoxOpen,
		sending: Schema.Boolean,
		user: opaque<UserInfoState>(),
		members: opaque<OrgMembersState>(),
		session: opaque<SessionRead>(),
	}),
	message: ThreadCardMessage,
	restore: false,
}).make({
	init: ({ props }) => ({
		replying: hasDraft(draftSessionStorageKeys.reply(props.thread.root.id)) ? 'restored' : null,
		sending: false,
		user: NO_USER,
		members: NO_MEMBERS,
		session: noLiveQueryRead(),
	}),
	update: {
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedSession: ($, { read }) => $.evolve({ session: read }),
		ClickedReply: ($) => $.evolve({ replying: 'opened' }),
		ClickedResolve: ($) => $.run(ResolveThread.make({ rootId: $.props.thread.root.id, resolved: true })),
		RequestedSaveReply: ($, { text }) =>
			$.run(
				ReplyToThread.make({
					user: $.model.user,
					task: $.props.doc.task,
					artifactId: $.props.doc.artifactId,
					rootId: $.props.thread.root.id,
					text,
				}),
			),
		RequestedCloseReply: ($) => $.evolve({ replying: null }),
		SettledReply: ($) =>
			$.evolve({ replying: null }).run(
				ClearCommentDraft.make({ key: draftSessionStorageKeys.reply($.props.thread.root.id) }),
			),
		RequestedSendThread: ($) => {
			if ($.model.sending) {
				return $.model
			}
			const { thread, doc } = $.props
			return $.evolve({ sending: true }).run(
				SendThread.make({
					sessionId: doc.sessionId,
					text: commentsMessage(doc.fileName, [thread], commentAuthorOf($.model.members.membersMap)),
					running: runningOf($.model.session),
					artifactId: doc.artifactId,
					rootId: thread.root.id,
				}),
			)
		},
		SettledSend: ($) => $.evolve({ sending: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('user', userInfoStream().pipe(Stream.map((user) => ThreadCardMessage.ChangedUser({ user })))),
		Subscription.make(
			'members',
			orgMembersStream().pipe(Stream.map((members) => ThreadCardMessage.ChangedMembers({ members }))),
		),
		Subscription.make('session', [props.doc.sessionId], ([sessionId]) =>
			sessionStream(sessionId).pipe(Stream.map((read) => ThreadCardMessage.ChangedSession({ read }))),
		),
	],
	view: (h, { replying, members }) => {
		const { thread, doc, focus } = h.props
		const personOf = commentPersonOf(members.membersMap)
		const replyDraft = draftSessionStorageKeys.reply(thread.root.id)
		return h.div
			.class(focus ? 'athread on' : 'athread')
			.onMount(ScrollOnce({ request: focus, block: 'center' }))
			.children(
				thread.quote ? h.blockquote.class('aquote').children(thread.quote) : null,
				[thread.root, ...thread.replies].map((row) =>
					CommentRow(h, {
						key: row.id,
						props: { comment: row, person: personOf(row), canSend: row === thread.root && !!doc.sessionId },
						onEmit: { RequestedSend: () => ThreadCardMessage.RequestedSendThread() },
					}),
				),
				replying
					? CommentBox(h, {
							props: {
								placeholder: 'Reply',
								action: 'Reply',
								draftKey: replyDraft,
								focus: replying === 'opened',
							},
							onEmit: {
								RequestedSave: ({ text }) => ThreadCardMessage.RequestedSaveReply({ text }),
								RequestedClose: () => ThreadCardMessage.RequestedCloseReply(),
							},
						})
					: h.div.class('acts').children(
							h.button
								.attrs({ type: 'button' })
								.class('btn ghost')
								.on('click', ThreadCardMessage.ClickedReply())
								.children('Reply'),
							h.button
								.attrs({ type: 'button' })
								.class('btn ghost')
								.on('click', ThreadCardMessage.ClickedResolve())
								.children(Icon(h, 'Check', Check, { class: 'i sm' }), ' Resolve'),
						),
			)
	},
})

// -- Resolved threads ------------------------------------------------------------------------------------------------

export const ResolvedThreadsProps = Schema.Struct({
	threads: opaque<readonly Thread[]>(),
	doc: opaque<DocContext>(),
})
export type ResolvedThreadsProps = typeof ResolvedThreadsProps.Type

export const ResolvedThreadsMessage = UiSchema.TaggedEnum({
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ClickedToggle: {},
	ClickedReopen: { rootId: Schema.String },
})

export const ReopenThread = Command.make(
	'app/minimalist/ReopenThread',
	{ args: { rootId: Schema.String } },
	({ rootId }) => setDocCommentResolved(rootId, false).pipe(Effect.as(silent())),
)

/**
 * Resolved threads, folded away at the end of the document until you want them back.
 *   ResolvedThreads(h, { props: { threads, doc } })
 */
export const ResolvedThreads = Html.component({
	name: 'DocResolvedThreads',
	props: ResolvedThreadsProps,
	model: Schema.Struct({ open: Schema.Boolean, members: opaque<OrgMembersState>() }),
	message: ResolvedThreadsMessage,
	restore: false,
}).make({
	init: () => ({ open: false, members: NO_MEMBERS }),
	update: {
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ClickedToggle: ($) => $.evolve({ open: (open) => !open }),
		ClickedReopen: ($, { rootId }) => $.run(ReopenThread.make({ rootId })),
	},
	subscriptions: () => [
		Subscription.make(
			'members',
			orgMembersStream().pipe(Stream.map((members) => ResolvedThreadsMessage.ChangedMembers({ members }))),
		),
	],
	view: (h, { open, members }) => {
		const { threads } = h.props
		const personOf = commentPersonOf(members.membersMap)
		return h.div.class('aresolved').children(
			h.button
				.attrs({ type: 'button', 'aria-expanded': String(open) })
				.class('linkbtn')
				.on('click', ResolvedThreadsMessage.ClickedToggle())
				.children(
					open
						? Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm', strokeWidth: 1.6 })
						: Icon(h, 'ChevronRight', ChevronRight, { class: 'i sm', strokeWidth: 1.6 }),
					plural(threads.length, 'resolved thread'),
				),
			open
				? threads.map((thread) =>
						h.div
							.key(thread.root.id)
							.class('athread done')
							.children(
								thread.quote ? h.blockquote.class('aquote').children(thread.quote) : null,
								h.div.class('acomment').children(
									h.div.class('who').children(
										Byline(h, { key: thread.root.id, ...personOf(thread.root) }),
										h.span
											.class('muted')
											.children(
												`${formatAge(toMs(thread.root.created_at))}${
													thread.replies.length > 0
														? ` · ${plural(thread.replies.length, 'reply', 'replies')}`
														: ''
												}`,
											),
										h.span.class('sp'),
										h.button
											.attrs({ type: 'button' })
											.class('btn ghost sm')
											.on(
												'click',
												ResolvedThreadsMessage.ClickedReopen({ rootId: thread.root.id }),
											)
											.children(
												Icon(h, 'RotateCcw', RotateCcw, { class: 'i sm', strokeWidth: 1.6 }),
												' Reopen',
											),
									),
									h.div.class('what').children(thread.root.content_text),
								),
							),
					)
				: null,
		)
	},
})
