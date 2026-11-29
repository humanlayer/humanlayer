import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown } from 'lucide'

import { navigate } from '@/effect-ui/router.ui'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/minimalist/components/Menu.ui'
import { orderTaskSessions } from '@/minimalist/lib/data'
import { taskSessionsStream } from '@/minimalist/lib/data.ui'
import { formatAgo, toMs } from '@/minimalist/lib/format'
import { chapterName, phaseOf } from '@/minimalist/lib/phases'
import { statusLabel } from '@/minimalist/lib/status'

export const ChapterMenuMessage = UiSchema.TaggedEnum({
	ChangedChapters: { chapters: opaque<ReadonlyArray<Session>>() },
	ClickedChapterButton: {},
	RequestedCloseMenu: {},
	PickedChapter: { sessionId: Schema.String },
	PickedNewSession: {},
})

export const GoToChapter = Command.make(
	'app/minimalist/GoToChapter',
	{ args: { taskId: Schema.String, sessionId: Schema.String } },
	({ taskId, sessionId }) =>
		navigate({ to: '/tasks/$taskId', params: { taskId }, search: { session: sessionId } }).pipe(
			Effect.as(Component.noop),
		),
)

export const GoToNewSession = Command.make(
	'app/minimalist/GoToNewSession',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/', search: { task: taskId } }).pipe(Effect.as(Component.noop)),
)

/**
 * The title bar's "› Research" crumb: the task's sessions, and a new one. A task
 * with one freeform session has nothing to switch between, so it shows nothing.
 * Draw it with a `key` per session when a view draws several.
 */
export const ChapterMenu = Html.component({
	name: 'MinimalistChapterMenu',
	props: Schema.Struct({ session: opaque<Session>() }),
	model: Schema.Struct({ open: Schema.Boolean, chapters: opaque<ReadonlyArray<Session>>() }),
	message: ChapterMenuMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ open: false, chapters: [] }),
	update: {
		ChangedChapters: ($, { chapters }) => $.evolve({ chapters }),
		ClickedChapterButton: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedChapter: ($, { sessionId }) => {
			const taskId = $.props.session.task_id
			const closed = $.evolve({ open: false })
			return taskId ? closed.run(GoToChapter.make({ taskId, sessionId })) : closed
		},
		PickedNewSession: ($) => {
			const taskId = $.props.session.task_id
			const closed = $.evolve({ open: false })
			return taskId ? closed.run(GoToNewSession.make({ taskId })) : closed
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('chapters', [props.session.task_id ?? null], ([taskId]) =>
			taskSessionsStream(taskId).pipe(
				Stream.map((read) =>
					ChapterMenuMessage.ChangedChapters({ chapters: orderTaskSessions(read.data ?? []) }),
				),
			),
		),
	],
	view: (h, model) => {
		const { session } = h.props
		const { open, chapters } = model
		if (chapters.length < 2 && !phaseOf(session)) {
			return h.text('')
		}
		const index = Math.max(
			0,
			chapters.findIndex((chapter) => chapter.id === session.id),
		)
		const anchorId = h.id('chapter-button')
		// The wrapper is `display: contents`: React drew the crumb, the button and its menu as siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.span.class('crumb').children('›'),
			h.button
				.attrs({ type: 'button', id: anchorId })
				.class('btn ghost chapter')
				// `.titlebar > .btn` keeps the React button from shrinking; the wrapper above hides it from that selector.
				.style({ flexShrink: '0' })
				.on('click', ChapterMenuMessage.ClickedChapterButton())
				.children(chapterName(session, index), Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' })),
			Menu(h, {
				props: { anchorId, open, width: 300 },
				onEmit: { RequestedClose: () => ChapterMenuMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).key('label').children('Sessions in this task'),
						...chapters.map((chapter, position) =>
							MenuItem(h, {
								label: `${chapterName(chapter, position)}${chapter.archived ? ' (archived)' : ''}`,
								detail: `${statusLabel(chapter.status)} · ${formatAgo(toMs(chapter.created_at))}`,
								checked: chapter.id === session.id,
								onSelect: ChapterMenuMessage.PickedChapter({ sessionId: chapter.id }),
							}).key(`chapter-${chapter.id}`),
						),
						session.task_id ? MenuSeparator(h).key('separator') : null,
						session.task_id
							? MenuItem(h, {
									label: 'New session in this task',
									onSelect: ChapterMenuMessage.PickedNewSession(),
								}).key('new-session')
							: null,
					],
				},
			}),
		)
	},
})
