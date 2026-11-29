import { HtmlCommand, HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import type { NotificationKind, NotificationRow } from '@/lib/notifications/notification-row'

import {
	AttentionList,
	AttentionListEvents,
	AttentionListMessage,
	DismissNotification,
	TaskOverview,
} from './AttentionList.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const KINDS: NotificationKind[] = ['ready_for_input', 'approval', 'session_failed']

const rows = (): NotificationRow[] =>
	KINDS.map((kind, index) => ({
		key: `${kind}:id`,
		kind,
		at: Date.now() - index * 60_000,
		actors: [{ agent: true }],
		count: 1,
		subject: `Subject ${index}`,
		taskName: 'Same task',
		detail: `Detail ${index}`,
		destination: { kind: 'session', sessionId: `session-${index}` },
		dismissible: kind !== 'approval',
	}))

const render = (value: { rows: NotificationRow[]; synced: boolean }) =>
	Effect.runPromise(HtmlServer.renderToHtml(AttentionList, value).pipe(Effect.map((r) => r.html)))

it('draws every row in order with its kind, key, count and the dismiss button only for dismissible ones', async () => {
	const html = await render({ rows: rows(), synced: true })
	expect(html).toContain('role="group"')
	expect(html).toContain('aria-label="Needs you"')
	expect(html).toContain('Needs you · 3')
	const keys = [...html.matchAll(/data-notification-key="([^"]*)"/g)].map((match) => match[1])
	expect(keys).toEqual(['ready_for_input:id', 'approval:id', 'session_failed:id'])
	expect(html.match(/class="row urgent notification-row"/g)).toHaveLength(3)
	expect(html.match(/title="Dismiss notification"/g)).toHaveLength(2)
	expect(html).toContain('aria-label="Dismiss notification for Subject 0"')
	expect(html).not.toContain('aria-label="Dismiss notification for Subject 1"')
	expect(html).toContain('Ready for input')
	expect(html).toContain('Same task')
})

it('shows an empty inbox only after the notifications synced', async () => {
	const waiting = await render({ rows: [], synced: false })
	expect(waiting).toContain('class="skeleton"')
	expect(waiting).not.toContain('Nothing needs you')
	const synced = await render({ rows: [], synced: true })
	expect(synced).toContain('Nothing needs you')
	expect(synced).not.toContain('Needs you ·')
})

it('draws the task overview under the list, waiting for its rows', async () => {
	const html = await Effect.runPromise(HtmlServer.renderToHtml(TaskOverview, {}).pipe(Effect.map((r) => r.html)))
	expect(html).toContain('<div class="section">Running</div>')
	expect(html).toContain('class="skeleton"')
	expect(html).not.toContain('Nothing running')
})

it('asks the page to open a clicked row', () =>
	run(
		Effect.gen(function* () {
			const [row] = rows()
			if (!row) {
				return
			}
			const s = yield* Story.make(AttentionList, { rows: rows(), synced: true })
			s.send(AttentionListMessage.ClickedNotification({ row })).emitted(
				AttentionListEvents.RequestedOpenNotification({ row }),
			)
		}),
	))

it('dismisses a row, then moves focus to the next row, or the list when it was the only one', () =>
	run(
		Effect.gen(function* () {
			const [first] = rows()
			if (!first) {
				return
			}
			const s = yield* Story.make(AttentionList, { rows: rows(), synced: true })
			s.send(AttentionListMessage.ClickedDismiss({ row: first, index: 0 })).expectExact(DismissNotification)
			s.resolve(
				DismissNotification,
				AttentionListMessage.CompletedDismissNotification({ dismissed: true, focusKey: 'approval:id' }),
			)
			s.resolve(HtmlCommand.Focus, { found: true }).resolve(HtmlCommand.ScrollIntoView, { found: true })
			const only = yield* Story.make(AttentionList, { rows: [first], synced: true })
			only.send(AttentionListMessage.ClickedDismiss({ row: first, index: 0 })).expectExact(DismissNotification)
			only.resolve(
				DismissNotification,
				AttentionListMessage.CompletedDismissNotification({ dismissed: true, focusKey: null }),
			)
			only.resolve(HtmlCommand.Focus, { found: true })
		}),
	))

it('leaves focus where it is when the row could not be dismissed', () =>
	run(
		Effect.gen(function* () {
			const [first] = rows()
			if (!first) {
				return
			}
			const s = yield* Story.make(AttentionList, { rows: rows(), synced: true })
			s.send(AttentionListMessage.PressedDismissKey({ row: first, index: 0 })).expectExact(DismissNotification)
			s.resolve(
				DismissNotification,
				AttentionListMessage.CompletedDismissNotification({ dismissed: false, focusKey: null }),
			)
			expect(s.pending).toEqual([])
		}),
	))

it('passes the overview link click up so the sidebar can close on a narrow window', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AttentionList, { rows: [], synced: true })
			s.send(AttentionListMessage.RequestedCloseSidebarTaskOverview()).emitted(
				AttentionListEvents.RequestedCloseSidebarOnNarrow(),
			)
		}),
	))
