import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'
import { Check, ChevronDown, ChevronRight, FileText, GitFork, MessageSquare } from 'lucide'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactUrlStream } from '@/hooks/useTaskArtifactUrl.ui'
import { Avatar, WiredUserAvatar } from '@/minimalist/components/Avatar.ui'
import { CopyButton } from '@/minimalist/components/CopyButton.ui'
import { StepGlyph } from '@/minimalist/components/icons.ui'
import { Prose } from '@/minimalist/components/Prose.ui'
import { StepList } from '@/minimalist/components/Steps.ui'
import { parseCommentMessage } from '@/minimalist/lib/artifact-comments'
import { artifactName, docKind, wordCount } from '@/minimalist/lib/artifacts'
import { isImage, splitAttachments } from '@/minimalist/lib/attachments'
import { canReview } from '@/minimalist/lib/data'
import { taskRowStream } from '@/minimalist/lib/data.ui'
import { parseDiffCommentMessage } from '@/minimalist/lib/diff-comments'
import { commonDir, formatClock, formatDuration, plural } from '@/minimalist/lib/format'
import type { PanelTab } from '@/minimalist/lib/thread-panel'
import { type FileEdits, latestTodos, type TodoItem, turnWrites } from '@/minimalist/lib/tools'
import type { Turn } from '@/minimalist/lib/transcript'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

type UserTurnValue = Extract<Turn, { kind: 'user' }>
type AgentTurnValue = Extract<Turn, { kind: 'agent' }>

// -- An attached file --------------------------------------------------------------------------------------------------

const SentFileMessage = UiSchema.TaggedEnum({ ChangedUrl: { url: Schema.UndefinedOr(Schema.String) } })

/** An attached file: images as a thumbnail that opens full size, anything else by name. */
const SentFile = Html.component({
	name: 'TranscriptSentFile',
	props: Schema.Struct({ taskId: Schema.optional(Schema.NullOr(Schema.String)), fileName: Schema.String }),
	model: Schema.Struct({ url: Schema.UndefinedOr(Schema.String) }),
	message: SentFileMessage,
}).make({
	init: () => ({ url: undefined }),
	update: { ChangedUrl: ($, { url }) => $.evolve({ url }) },
	subscriptions: ({ props }) => [
		Subscription.make('url', [props.fileName, props.taskId ?? null], ([fileName, taskId]) =>
			taskArtifactUrlStream({ taskId: taskId ?? undefined, fileName }).pipe(
				Stream.map((read) => read.url),
				Stream.changes,
				Stream.map((url) => SentFileMessage.ChangedUrl({ url })),
			),
		),
	],
	view: (h, { url }) => {
		const { fileName } = h.props
		const name = artifactName(fileName)
		if (isImage(fileName) && url) {
			return h.a
				.class('sent-image')
				.attrs({ href: url, target: '_blank', rel: 'noreferrer', title: name })
				.children(h.img.attrs({ src: url, alt: name }))
		}
		return h.a
			.class('attachment')
			.attrs({ href: url, target: '_blank', rel: 'noreferrer', title: name })
			.children(Icon(h, 'FileText', FileText, { class: 'i sm', strokeWidth: 1.6 }), h.span.children(name))
	},
})

// -- A user's turn -----------------------------------------------------------------------------------------------------

/** Comments sent from a document or the diff read as a short list, not the XML the agent receives. */
const messageBody = <Msg>(h: Html.H<Msg>, text: string, taskId: string | null | undefined) => {
	const sent = parseCommentMessage(text) ?? parseDiffCommentMessage(text)
	if (!sent) {
		const message = splitAttachments(text)
		return [
			message.files.length > 0
				? h.div
						.class('sent-files')
						.children(
							message.files.map((fileName) =>
								SentFile(h, { key: fileName, props: { taskId, fileName } }),
							),
						)
				: null,
			message.text ? h.div.class('bubble').children(message.text) : null,
		]
	}
	return [
		h.div.class('bubble sent-comments').children(
			h.div
				.class('lbl')
				.children(
					Icon(h, 'MessageSquare', MessageSquare, { class: 'i sm', strokeWidth: 1.6 }),
					plural(sent.comments.length, 'comment'),
					sent.file ? ` on ${sent.file}` : '',
				),
			sent.comments.map((comment, index) =>
				h.div
					.key(String(index))
					.class('sc')
					.children(
						comment.quote ? h.div.class('q').children(comment.quote) : null,
						comment.lines.map((line, row) => h.div.key(String(row)).children(line)),
					),
			),
		),
	]
}

const UserTurnMessage = UiSchema.TaggedEnum({
	ClickedFork: {},
	RequestedToastCopy: { text: Schema.String },
})

const UserTurnEvents = UiSchema.TaggedEnum({ RequestedFork: { id: Schema.String, text: Schema.String } })

/**
 * What a person said: their avatar in a shared task, the message (or the comments and files it carried), and the
 * hover actions. `canFork` shows the Fork button, which asks the parent with `RequestedFork`.
 *   UserTurn(h, { key: turn.id, props: { turn, taskId, multiplayer, canFork }, onEmit: { RequestedFork: ({ id, text }) => ... } })
 */
export const UserTurn = Html.component({
	name: 'TranscriptUserTurn',
	props: Schema.Struct({
		turn: opaque<UserTurnValue>(),
		taskId: Schema.optional(Schema.NullOr(Schema.String)),
		multiplayer: Schema.Boolean,
		canFork: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: UserTurnMessage,
	events: UserTurnEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedFork: ($) => $.emit(UserTurnEvents.RequestedFork({ id: $.props.turn.id, text: $.props.turn.text })),
		RequestedToastCopy: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	view: (h) => {
		const { turn, taskId, multiplayer, canFork } = h.props
		return h.div.class('turn-user').children(
			multiplayer
				? turn.userId
					? WiredUserAvatar(h, { key: 'avatar', props: { userId: turn.userId, size: 24 } })
					: Avatar(h, { key: 'avatar', props: { name: turn.author ?? 'Unknown member', size: 24 } })
				: null,
			h.div.class('msg').children(
				messageBody(h, turn.text, taskId),
				h.div.class('turn-actions hover-reveal').children(
					canFork
						? h.button
								.attrs({
									type: 'button',
									title: 'Fork from this message',
									'aria-label': 'Fork from this message',
								})
								.on('click', UserTurnMessage.ClickedFork())
								.children(Icon(h, 'GitFork', GitFork, { class: 'i sm' }))
						: null,
					CopyButton(h, {
						key: 'copy',
						props: { text: () => turn.text, label: 'Copy message' },
						onEmit: { RequestedToast: ({ text }) => UserTurnMessage.RequestedToastCopy({ text }) },
					}),
					h.span.class('stamp').children(turn.author ? `${turn.author} · ` : '', formatClock(turn.at)),
				),
			),
		)
	},
})

// -- A document the agent wrote ----------------------------------------------------------------------------------------

const DocCardMessage = UiSchema.TaggedEnum({
	ChangedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedContent: { content: Schema.String },
	ChangedOpenComments: { count: Schema.Number },
	ClickedDocCard: {},
})

const DocCardEvents = UiSchema.TaggedEnum({ RequestedOpen: { tab: opaque<PanelTab>() } })

/**
 * A document the agent wrote this turn, with enough to decide whether to open it. Draws nothing until the task's
 * documents have synced the file. `RequestedOpen` carries the `artifact:<id>` tab.
 *   DocCard(h, { key: fileName, props: { taskId, fileName }, onEmit: { RequestedOpen: ({ tab }) => ... } })
 */
export const DocCard = Html.component({
	name: 'TranscriptDocCard',
	props: Schema.Struct({ taskId: Schema.String, fileName: Schema.String }),
	model: Schema.Struct({
		artifactId: Schema.NullOr(Schema.String),
		content: Schema.String,
		openComments: Schema.Number,
	}),
	message: DocCardMessage,
	events: DocCardEvents,
}).make({
	init: () => ({ artifactId: null, content: '', openComments: 0 }),
	update: {
		ChangedArtifactId: ($, { artifactId }) =>
			artifactId === $.model.artifactId ? $.model : $.evolve({ artifactId, content: '', openComments: 0 }),
		ChangedContent: ($, { content }) => $.evolve({ content }),
		ChangedOpenComments: ($, { count }) => $.evolve({ openComments: count }),
		ClickedDocCard: ($) =>
			$.model.artifactId === null
				? $.model
				: $.emit(DocCardEvents.RequestedOpen({ tab: `artifact:${$.model.artifactId}` })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('artifact', [props.taskId, props.fileName], ([taskId, fileName]) =>
			taskArtifactsStream(taskId).pipe(
				Stream.map((rows) => rows.find((row) => row.file_name === fileName)?.id ?? null),
				Stream.changes,
				Stream.map((artifactId) => DocCardMessage.ChangedArtifactId({ artifactId })),
			),
		),
		Subscription.make('content', [model.artifactId], ([artifactId]) =>
			artifactContentStream(artifactId).pipe(
				Stream.map((read) => read.artifact?.content ?? ''),
				Stream.changes,
				Stream.map((content) => DocCardMessage.ChangedContent({ content })),
			),
		),
		Subscription.make('comments', [model.artifactId], ([artifactId]) =>
			syncLiveQueryStream((q, { artifactCommentsCollection: comments }) =>
				artifactId
					? q.from({ comments }).where(({ comments }) => eq(comments.artifact_id, artifactId))
					: undefined,
			).pipe(
				Stream.map(
					(read) =>
						(read.data ?? []).filter(
							(row) => !row.is_deleted && !row.is_resolved && !row.reply_to_comment_id,
						).length,
				),
				Stream.changes,
				Stream.map((count) => DocCardMessage.ChangedOpenComments({ count })),
			),
		),
	],
	view: (h, { artifactId, content, openComments }) => {
		if (artifactId === null) {
			return h.text('')
		}
		const { fileName } = h.props
		const words = wordCount(content)
		const facts = [
			docKind(fileName),
			words ? `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}` : null,
			openComments ? plural(openComments, 'comment') : null,
		]
		return h.button
			.attrs({ type: 'button' })
			.class('doccard')
			.on('click', DocCardMessage.ClickedDocCard())
			.children(
				Icon(h, 'FileText', FileText, { class: 'i', strokeWidth: 1.6 }),
				h.span
					.class('t')
					.children(
						h.b.children(artifactName(fileName)),
						h.span.class('muted').children(facts.filter(Boolean).join(' · ')),
					),
				h.span.class('btn').children('Open'),
			)
	},
})

// -- The plan and the edits --------------------------------------------------------------------------------------------

const todoMark = <Msg>(h: Html.H<Msg>, status: TodoItem['status']) => {
	if (status === 'completed') {
		return h.span.class('box done').children(Icon(h, 'Check', Check, { strokeWidth: 3 }))
	}
	return status === 'in_progress' ? h.span.class('spin') : h.span.class('box')
}

/** The agent's plan: how many items are done, then each one. */
export const TodoCard = <Msg>(h: Html.H<Msg>, input: { readonly todos: readonly TodoItem[] }) => {
	const { todos } = input
	const done = todos.filter((todo) => todo.status === 'completed').length
	return h.div.class('todo').children(
		h.div.class('h').children('Plan · ', String(done), ' of ', String(todos.length), ' done'),
		todos.map((todo, index) =>
			h.div
				.key(String(index))
				.class('it')
				.children(
					todoMark(h, todo.status),
					h.span.class(todo.status === 'completed' ? 'done-t' : undefined).children(todo.content),
					todo.status === 'pending'
						? null
						: h.span.class('sr-only').children(', ', todo.status === 'completed' ? 'done' : 'in progress'),
				),
		),
	)
}

const LISTED_FILES = 4

/**
 * What the turn changed: totals, then each file. `onReview` makes the header and the rows buttons that open Review
 * scrolled to a file (none for the header of several files); without it they are plain text. Returns null when no
 * line changed.
 *   EditsSummary(h, { files, onReview: (file) => ClickedReview({ file }) })
 */
export const EditsSummary = <Msg>(
	h: Html.H<Msg>,
	input: { readonly files: readonly FileEdits[]; readonly onReview?: ((file?: string) => Msg) | undefined },
) => {
	const { files: rows, onReview } = input
	const totals = rows.reduce((acc, row) => ({ added: acc.added + row.added, removed: acc.removed + row.removed }), {
		added: 0,
		removed: 0,
	})
	if (totals.added === 0 && totals.removed === 0) {
		return null
	}
	// Past the limit, the last row counts the rest; a single leftover file just gets its own row.
	const listed = rows.length > LISTED_FILES + 1 ? LISTED_FILES : rows.length
	const root = commonDir(rows.map((row) => row.path))
	// One file needs no list: the header names it and Review opens on it.
	const only = rows.length === 1 ? rows[0]?.path : undefined
	const rest = plural(rows.length - listed, 'more file')
	return h.div.class('diffcard edits').children(
		h.div.class('h').children(
			StepGlyph(h, { icon: 'file' }),
			h.b
				.class('ell')
				.attrs({ title: only })
				.children('Edited ', only ? (only.split('/').at(-1) ?? '') : plural(rows.length, 'file')),
			h.span.class('add').children('+', String(totals.added)),
			h.span.class('del').children('−', String(totals.removed)),
			onReview
				? h.button
						.attrs({ type: 'button' })
						.class('btn ghost review-link')
						.on('click', onReview(only))
						.children('Review')
				: null,
		),
		rows.slice(0, only ? 0 : listed).map(({ path, added, removed }) => {
			const relative = path.slice(root.length)
			const slash = relative.lastIndexOf('/')
			const row = [
				h.span
					.class('ell')
					.children(
						relative.slice(slash + 1),
						slash > 0 ? h.span.class('muted').children(' ', relative.slice(0, slash)) : null,
					),
				h.span.class('add').children('+', String(added)),
				h.span.class('del').children('−', String(removed)),
			]
			return onReview
				? h.button
						.key(path)
						.attrs({ type: 'button', title: path })
						.class('ef')
						.on('click', onReview(path))
						.children(row)
				: h.div.key(path).attrs({ title: path }).class('ef').children(row)
		}),
		listed < rows.length
			? onReview
				? h.button.attrs({ type: 'button' }).class('ef muted').on('click', onReview(undefined)).children(rest)
				: h.div.class('ef muted').children(rest)
			: null,
	)
}

// -- An agent's turn ---------------------------------------------------------------------------------------------------

const AgentTurnMessage = UiSchema.TaggedEnum({
	ToggledWorked: {},
	ToggledStep: { key: Schema.String },
	RequestedToastSteps: { text: Schema.String },
	RequestedToastCopy: { text: Schema.String },
	RequestedToastAnswer: { text: Schema.String },
	ClickedReview: { file: Schema.optional(Schema.String) },
	RequestedOpenDocCard: { tab: opaque<PanelTab>() },
})

const AgentTurnEvents = UiSchema.TaggedEnum({
	RequestedOpen: { tab: opaque<PanelTab>(), file: Schema.optional(Schema.String) },
})

const isWaiting = (turn: AgentTurnValue) =>
	turn.steps.some((step) => step.kind === 'tool' && step.approvalStatus === 'pending')

// Closed by the reader, or else open while the turn runs or waits on an approval.
const isWorkedOpen = (open: boolean | null, props: { readonly turn: AgentTurnValue; readonly live: boolean }) =>
	open ?? (props.live || isWaiting(props.turn))

const toggledOpenSteps = (open: ReadonlySet<string>, key: string): ReadonlySet<string> => {
	const next = new Set(open)
	if (next.has(key)) {
		next.delete(key)
	} else {
		next.add(key)
	}
	return next
}

/**
 * What the agent did in one turn: a "Worked for" row that opens its steps, the plan, the answer, the documents it
 * wrote and what it changed. `reviewable` and `canOpen` decide whether the edits card and the document cards open a side
 * panel tab (`RequestedOpen`). A failed copy asks `UiProvider` for a toast.
 *   AgentTurn(h, { key: turn.id, props: { turn, live, taskId, reviewable, canOpen }, onEmit: { RequestedOpen: ({ tab, file }) => ... } })
 */
export const AgentTurn = Html.component({
	name: 'TranscriptAgentTurn',
	props: Schema.Struct({
		turn: opaque<AgentTurnValue>(),
		live: Schema.Boolean,
		taskId: Schema.optional(Schema.NullOr(Schema.String)),
		reviewable: Schema.Boolean,
		canOpen: Schema.Boolean,
	}),
	model: Schema.Struct({ open: Schema.NullOr(Schema.Boolean), openSteps: opaque<ReadonlySet<string>>() }),
	message: AgentTurnMessage,
	events: AgentTurnEvents,
}).make({
	init: () => ({ open: null, openSteps: new Set<string>() }),
	update: {
		// Closing draws the steps afresh the next time, as React's rows did.
		ToggledWorked: ($) => $.evolve({ open: !isWorkedOpen($.model.open, $.props), openSteps: new Set<string>() }),
		ToggledStep: ($, { key }) => $.evolve({ openSteps: toggledOpenSteps($.model.openSteps, key) }),
		RequestedToastSteps: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedToastCopy: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedToastAnswer: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		ClickedReview: ($, { file }) => $.emit(AgentTurnEvents.RequestedOpen({ tab: 'review', file })),
		RequestedOpenDocCard: ($, { tab }) => $.emit(AgentTurnEvents.RequestedOpen({ tab })),
	},
	view: (h, { open, openSteps }) => {
		const { turn, live, taskId, reviewable, canOpen } = h.props
		const isOpen = isWorkedOpen(open, h.props)
		const elapsed = (live ? Date.now() : turn.endedAt) - turn.startedAt
		const duration = elapsed < 1000 ? 'a moment' : formatDuration(elapsed)
		const todos = latestTodos(turn.steps)
		const { docs, files } = turnWrites(turn.steps)
		return h.div.class('agent-turn').children(
			turn.steps.length > 0
				? h.button
						.attrs({ type: 'button', 'aria-expanded': String(isOpen) })
						.class('worked')
						.on('click', AgentTurnMessage.ToggledWorked())
						.children(
							live ? `Working for ${duration}` : `Worked for ${duration}`,
							isOpen
								? Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' })
								: Icon(h, 'ChevronRight', ChevronRight, { class: 'i sm' }),
						)
				: null,
			isOpen
				? h.div.class('steps').children(
						StepList(h, {
							steps: turn.steps,
							open: openSteps,
							onToggle: (key) => AgentTurnMessage.ToggledStep({ key }),
							onToast: (text) => AgentTurnMessage.RequestedToastSteps({ text }),
						}),
					)
				: null,
			todos.length > 0 && (live || !isOpen) ? TodoCard(h, { todos }) : null,
			turn.answer
				? Prose(h, {
						key: 'answer',
						props: { text: turn.answer },
						onEmit: { RequestedToast: ({ text }) => AgentTurnMessage.RequestedToastAnswer({ text }) },
					})
				: null,
			!live && taskId && canOpen
				? docs.map((fileName) =>
						DocCard(h, {
							key: fileName,
							props: { taskId, fileName },
							onEmit: { RequestedOpen: ({ tab }) => AgentTurnMessage.RequestedOpenDocCard({ tab }) },
						}),
					)
				: null,
			!live && files.length > 0
				? EditsSummary(h, {
						files,
						onReview:
							canOpen && reviewable ? (file) => AgentTurnMessage.ClickedReview({ file }) : undefined,
					})
				: null,
			!live && turn.answer
				? h.div.class('turn-actions hover-reveal').children(
						CopyButton(h, {
							key: 'copy-response',
							props: { text: () => turn.answer ?? '', label: 'Copy response' },
							onEmit: { RequestedToast: ({ text }) => AgentTurnMessage.RequestedToastCopy({ text }) },
						}),
						h.span.class('stamp').children(formatClock(turn.endedAt)),
					)
				: null,
		)
	},
})

// -- The transcript ----------------------------------------------------------------------------------------------------

/**
 * Whether the task has a Review tab for the edits cards to open: the `reviewable` input of `Transcript`. Key the
 * Subscription on [taskId]; a null id reads as false.
 *   Subscription.make('reviewable', [taskId], ([taskId]) =>
 *     transcriptReviewableStream(taskId).pipe(Stream.map((reviewable) => ChangedReviewable({ reviewable }))))
 */
export const transcriptReviewableStream = (taskId: string | null | undefined): Stream.Stream<boolean> =>
	taskRowStream(taskId).pipe(
		Stream.map((read) => {
			const task = read.data?.[0] ?? null
			return task !== null && canReview(task)
		}),
		Stream.changes,
	)

/**
 * The turns of a thread, one block each, then "Starting…" while the agent has yet to answer. Returns the blocks for the
 * caller to spread into the element that holds them (a fragment has no element of its own). `reviewable` is
 * `transcriptReviewableStream(taskId)`; `onFork` shows the Fork button on every user message after the first, and
 * `onOpen` lets the edits and document cards open a side panel tab. Give each its message.
 *   h.div.children(Transcript(h, { turns, running, taskId, reviewable, onFork: (turn) => ..., onOpen: (tab, file) => ... }))
 */
export const Transcript = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly turns: readonly Turn[]
		readonly running: boolean
		readonly reviewable: boolean
		readonly taskId?: string | null | undefined
		readonly multiplayer?: boolean | undefined
		readonly onFork?: ((turn: { id: string; text: string }) => Msg) | undefined
		readonly onOpen?: ((tab: PanelTab, file?: string) => Msg) | undefined
	},
) => {
	const { turns, running, reviewable, taskId, multiplayer = false, onFork, onOpen } = input
	const firstUser = turns.findIndex((turn) => turn.kind === 'user')
	return [
		...turns.map((turn, index) => {
			if (turn.kind === 'user') {
				return UserTurn(h, {
					key: turn.id,
					props: { turn, multiplayer, taskId, canFork: index > firstUser && onFork !== undefined },
					onEmit: { RequestedFork: (forked) => (onFork ? onFork(forked) : undefined) },
				})
			}
			if (turn.kind === 'compaction') {
				return h.div
					.key(turn.id)
					.class('compact-divider')
					.children('Earlier messages summarized to save context')
			}
			return AgentTurn(h, {
				key: turn.id,
				props: {
					turn,
					live: running && index === turns.length - 1,
					taskId,
					reviewable,
					canOpen: onOpen !== undefined,
				},
				onEmit: { RequestedOpen: ({ tab, file }) => (onOpen ? onOpen(tab, file) : undefined) },
			})
		}),
		running && turns.at(-1)?.kind !== 'agent'
			? h.div.class('worked flush').children(h.span.class('spin'), ' Starting…')
			: null,
	]
}
