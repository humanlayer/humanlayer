import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq, queryOnce } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { Archive, Ellipsis } from 'lucide'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { hrefOf, navigate, pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { useDraftsStore } from '@/hooks/stores/draftsStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { WiredUserAvatar } from '@/minimalist/components/Avatar.ui'
import { Menu, MenuItem, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { TextDialog } from '@/minimalist/components/TextDialog.ui'
import { openTaskIdOf, type TaskRow } from '@/minimalist/lib/data.ui'
import { newTaskDraftKey } from '@/minimalist/lib/drafts'
import { formatAge } from '@/minimalist/lib/format'
import { phaseOf } from '@/minimalist/lib/phases'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import { statusText } from '@/minimalist/lib/status'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { archiveTarget } from '@/minimalist/lib/use-archive.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import { markSessionsReadEffect, markTaskUnreadEffect, taskUnreadStream } from '@/minimalist/lib/use-unread.ui'
import { getTaskShareUrl } from '@/utils/sharing-links'
import { getTextFromContent } from '@/utils/tiptap-content'

// `Icon` names are the lucide-react exports: lucide-react's MoreHorizontal renders lucide's Ellipsis.
const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

// -- The mark at the end of a row -------------------------------------------------------------------------------------

// `useHasDraft(keys)` as a Stream: whether any of these drafts holds text.
const hasDraftStream = (keysKey: string): Stream.Stream<boolean> => {
	const keys = keysKey.split(',')
	return zustandStream(useDraftsStore, (state) =>
		keys.some((key) => getTextFromContent(state.drafts[key] ?? null).trim() !== ''),
	)
}

export const TaskMarkProps = Schema.Struct({
	row: opaque<TaskRow>(),
	unread: Schema.Boolean,
	selected: Schema.Boolean,
})
export type TaskMarkProps = typeof TaskMarkProps.Type

const TaskMarkMessage = UiSchema.TaggedEnum({ ChangedDrafted: { drafted: Schema.Boolean } })

/**
 * The most urgent of running, needs you, failed and unread; then "Draft" when a message is half
 * written somewhere else than the open task; otherwise the RPI phase or age.
 *   TaskMark(h, { props: { row, unread, selected } })
 */
export const TaskMark = Html.component({
	name: 'MinimalistTaskMark',
	props: TaskMarkProps,
	model: Schema.Struct({ drafted: Schema.Boolean }),
	message: TaskMarkMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ drafted: false }),
	update: { ChangedDrafted: ($, { drafted }) => $.evolve({ drafted }) },
	subscriptions: ({ props }) => [
		Subscription.make(
			'drafted',
			[[...props.row.sessions.map((session) => session.id), newTaskDraftKey(props.row.task.id)].join(',')],
			([keysKey]) =>
				hasDraftStream(keysKey).pipe(Stream.map((drafted) => TaskMarkMessage.ChangedDrafted({ drafted }))),
		),
	],
	view: (h, { drafted }) => {
		const { row, unread, selected } = h.props
		if (row.attention === 'running') {
			return h.span.class('spin')
		}
		if (row.attention === 'needs-you') {
			return h.span.class('dot warn')
		}
		if (row.attention === 'failed') {
			return h.span.class('dot err')
		}
		if (unread) {
			return h.span.class('dot')
		}
		if (drafted && !selected) {
			return h.span.class('meta draft').children('Draft')
		}
		const phase = row.latest ? phaseOf(row.latest) : null
		return h.span.class('meta').children(phase ?? formatAge(row.lastActivity))
	},
})

// -- The row ----------------------------------------------------------------------------------------------------------

// The task on screen, from the address and the open session's task: `useOpenTaskId()` read once, when it is needed.
const readOpenTaskId = async (): Promise<string | undefined> => {
	const { state } = readRouter()
	const params = state.matches.at(-1)?.params as Readonly<Record<string, string | undefined>> | undefined
	const search = state.location.search as Readonly<Record<string, unknown>>
	let sessionTaskId: string | null | undefined
	const sync = readBridge(SyncBridge)
	if (!params?.taskId && params?.sessionId && sync !== null) {
		const { sessionId } = params
		const session = await queryOnce((q) =>
			q
				.from({ session: sync.sessionsCollection })
				.where(({ session }) => eq(session.id, sessionId))
				.findOne(),
		)
		sessionTaskId = session?.task_id
	}
	return openTaskIdOf({
		taskId: params?.taskId,
		sessionTaskId,
		pathname: state.location.pathname,
		searchTask: typeof search.task === 'string' ? search.task : undefined,
	})
}

export const TaskItemProps = Schema.Struct({ row: opaque<TaskRow>(), selected: Schema.Boolean })
export type TaskItemProps = typeof TaskItemProps.Type

export const TaskItemMessage = UiSchema.TaggedEnum({
	ChangedUnread: { unread: Schema.Boolean },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedPathname: { pathname: Schema.String },
	ClickedTaskLink: {},
	RightClickedRow: {},
	ClickedMore: {},
	RequestedCloseMenu: {},
	ClickedArchiveButton: {},
	ClickedRename: {},
	ClickedToggleRead: {},
	ClickedMenuArchive: {},
	ClickedCopyLink: {},
	ClickedOpenInNewWindow: {},
	RequestedCloseRename: {},
	SettledArchive: {},
})

const GoToTask = Command.make('app/minimalist/GoToTaskItem', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/tasks/$taskId', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

const ArchiveTask = Command.make('app/minimalist/ArchiveTaskItem', { args: { taskId: Schema.String } }, ({ taskId }) =>
	Effect.promise(() => archiveTarget({ kind: 'task', id: taskId }, true)).pipe(
		Effect.as(TaskItemMessage.SettledArchive()),
	),
)

// Marking the open task unread steps back to the home screen first, so the open task id is read when it is asked for.
const MarkUnread = Command.make(
	'app/minimalist/MarkTaskItemUnread',
	{ args: { taskId: Schema.String, latestSessionId: Schema.String } },
	({ taskId, latestSessionId }) =>
		Effect.promise(readOpenTaskId).pipe(
			Effect.flatMap((openTaskId) => markTaskUnreadEffect(taskId, latestSessionId, openTaskId)),
			Effect.as(Component.noop),
		),
)

const MarkRead = Command.make(
	'app/minimalist/MarkTaskItemRead',
	{ args: { sessionIds: Schema.Array(Schema.String) } },
	({ sessionIds }) => markSessionsReadEffect(sessionIds).pipe(Effect.as(Component.noop)),
)

const CopyLink = Command.make('app/minimalist/CopyTaskItemLink', { args: { taskId: Schema.String } }, ({ taskId }) =>
	Effect.sync(() =>
		copyText(getTaskShareUrl(taskId), 'Link copied', 'Could not copy the link. Copy it from the address bar.'),
	).pipe(Effect.as(Component.noop)),
)

const OpenInNewWindow = Command.make(
	'app/minimalist/OpenTaskItemInNewWindow',
	{ args: { taskId: Schema.String } },
	({ taskId }) =>
		// A new window opens in this app; a copied link opens the web app, which can hand off to the desktop app.
		Effect.sync(() => void window.open(`${window.location.origin}/tasks/${taskId}`, '_blank', 'noopener')).pipe(
			Effect.as(Component.noop),
		),
)

/**
 * A task in the sidebar: its name and state, archive on hover, and a menu on right-click or "More". Draw it under a
 * `UiProvider`; give each row a `key`:
 *   TaskItem(h, { key: row.task.id, props: { row, selected } })
 */
export const TaskItem = Html.component({
	name: 'MinimalistTaskItem',
	props: TaskItemProps,
	model: Schema.Struct({
		open: Schema.Boolean,
		renaming: Schema.Boolean,
		unread: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		pathname: Schema.String,
		archiving: Schema.Boolean,
	}),
	message: TaskItemMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
}).make({
	init: () => ({ open: false, renaming: false, unread: false, userId: null, pathname: '', archiving: false }),
	update: {
		ChangedUnread: ($, { unread }) => $.evolve({ unread }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ClickedTaskLink: ($) =>
			$.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()).run(
				GoToTask.make({ taskId: $.props.row.task.id }),
			),
		RightClickedRow: ($) => $.evolve({ open: true }),
		ClickedMore: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		ClickedArchiveButton: ($) =>
			$.model.archiving
				? $.model
				: $.evolve({ open: false, archiving: true }).run(ArchiveTask.make({ taskId: $.props.row.task.id })),
		ClickedMenuArchive: ($) =>
			$.model.archiving
				? $.evolve({ open: false })
				: $.evolve({ open: false, archiving: true }).run(ArchiveTask.make({ taskId: $.props.row.task.id })),
		SettledArchive: ($) => $.evolve({ archiving: false }),
		ClickedRename: ($) => $.evolve({ open: false, renaming: true }),
		ClickedToggleRead: ($) => {
			const { row } = $.props
			const next = $.evolve({ open: false })
			if ($.model.unread) {
				return next.run(MarkRead.make({ sessionIds: row.sessions.map((session) => session.id) }))
			}
			return row.latest
				? next.run(MarkUnread.make({ taskId: row.task.id, latestSessionId: row.latest.id }))
				: next
		},
		ClickedCopyLink: ($) => $.evolve({ open: false }).run(CopyLink.make({ taskId: $.props.row.task.id })),
		ClickedOpenInNewWindow: ($) =>
			$.evolve({ open: false }).run(OpenInNewWindow.make({ taskId: $.props.row.task.id })),
		RequestedCloseRename: ($) => $.evolve({ renaming: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('unread', [props.row.sessions.map((session) => session.id).join(',')], ([idsKey]) =>
			taskUnreadStream(idsKey).pipe(Stream.map((unread) => TaskItemMessage.ChangedUnread({ unread }))),
		),
		Subscription.make(
			'auth-user',
			browserAuthStream().pipe(
				Stream.map((auth) => TaskItemMessage.ChangedUserId({ userId: auth.user?.id ?? null })),
			),
		),
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => TaskItemMessage.ChangedPathname({ pathname }))),
		),
	],
	view: (h, model) => {
		const { row, selected } = h.props
		const { open, renaming, unread, userId, pathname, archiving } = model
		const taskId = row.task.id
		const latest = row.latest
		const anchorId = h.id('row')
		const status = statusText(row, unread)
		const to = `/tasks/${taskId}`
		const active = pathname === to || pathname.startsWith(`${to}/`)
		const linkClass = ['row', 'child', selected ? 'sel' : '', unread ? 'unread' : '', active ? 'active' : '']
			.filter(Boolean)
			.join(' ')
		const link = h.a
			.attr('href', hrefOf({ to: '/tasks/$taskId', params: { taskId } }))
			.class(linkClass)
			.attr('title', row.task.name ?? undefined)
			.attr('data-status', active ? 'active' : undefined)
			.attr('aria-current', selected || active ? 'page' : undefined)
			.on('click', (click) => (isPlainLeftClick(click) ? TaskItemMessage.ClickedTaskLink() : undefined), {
				preventDefault: true,
			})
			.children(
				h.span
					.class('t')
					.children(row.task.is_draft ? row.task.name || 'Untitled draft' : (row.task.name ?? '')),
				// Someone else's task, which you started a session in, shows whose it is.
				userId && row.task.resource_owner_user_id !== userId
					? WiredUserAvatar(h, { props: { userId: row.task.resource_owner_user_id, size: 16 } })
					: null,
				// The mark hides while the row has focus, so its meaning goes in the link's name.
				status ? h.span.class('sr-only').children(', ', status) : null,
				h.span
					.attr('aria-hidden', 'true')
					.class('rowmeta')
					.children(TaskMark(h, { props: { row, unread, selected } })),
			)
		return h.div
			.attr('id', anchorId)
			.class('task-row')
			.on('contextmenu', TaskItemMessage.RightClickedRow(), { preventDefault: true })
			.children(
				link,
				h.span.class('row-acts').children(
					h.button
						.attrs({
							type: 'button',
							title: `Archive task (${shortcutHint('archive')})`,
							'aria-label': `Archive ${row.task.name}`,
						})
						.disabled(archiving)
						.on('click', TaskItemMessage.ClickedArchiveButton())
						.children(Icon(h, 'Archive', Archive, { class: 'i sm', strokeWidth: 1.6 })),
					h.button
						.attrs({ type: 'button', title: 'More', 'aria-label': `More for ${row.task.name}` })
						.on('click', TaskItemMessage.ClickedMore())
						.children(Icon(h, 'MoreHorizontal', Ellipsis, { class: 'i sm', strokeWidth: 1.6 })),
				),
				Menu(h, {
					props: { anchorId, open, placement: 'below-end', width: 220 },
					onEmit: { RequestedClose: () => TaskItemMessage.RequestedCloseMenu() },
					slots: {
						body: [
							MenuItem(h, { label: 'Rename', onSelect: TaskItemMessage.ClickedRename() }).key('rename'),
							MenuItem(h, {
								label: unread ? 'Mark as read' : 'Mark as unread',
								kbd: unread ? undefined : shortcutHint('mark-unread'),
								disabled: !latest,
								onSelect: TaskItemMessage.ClickedToggleRead(),
							}).key('read'),
							MenuItem(h, {
								label: 'Archive',
								kbd: shortcutHint('archive'),
								onSelect: TaskItemMessage.ClickedMenuArchive(),
							}).key('archive'),
							MenuSeparator(h).key('separator'),
							MenuItem(h, { label: 'Copy link', onSelect: TaskItemMessage.ClickedCopyLink() }).key(
								'copy-link',
							),
							MenuItem(h, {
								label: 'Open in new window',
								onSelect: TaskItemMessage.ClickedOpenInNewWindow(),
							}).key('new-window'),
						],
					},
				}),
				renaming
					? TextDialog(h, {
							props: {
								title: 'Rename task',
								initialValue: row.task.name ?? '',
								submitLabel: 'Save name',
								onSave: (name) => readApi().client.tasks.update({ taskId, name }),
							},
							onEmit: { RequestedClose: () => TaskItemMessage.RequestedCloseRename() },
						})
					: null,
			)
	},
})
