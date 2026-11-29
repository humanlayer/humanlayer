import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import type { Session } from '@humanlayer/db/tables/sessions'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import { ChapterMenu, ChapterMenuMessage, GoToChapter, GoToNewSession } from './ChapterMenu.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// SAFETY: a test: the menu reads only the columns given here.
const session = (id: string, extra: object = {}) => ({ id, task_id: 'task-1', status: 'idle', ...extra }) as Session

const render = (value: Session) =>
	Effect.runPromise(HtmlServer.renderToHtml(ChapterMenu, { session: value }).pipe(Effect.map((r) => r.html)))

it('shows nothing for a freeform session that has nothing to switch between', async () => {
	expect(await render(session('s1', { labels: [] }))).not.toContain('crumb')
})

it('shows the phase as a crumb with its chevron', async () => {
	const html = await render(session('s1', { labels: [{ name: 'rpi:plan' }] }))
	expect(html).toContain('<span class="crumb">›</span>')
	expect(html).toContain('btn ghost chapter')
	expect(html).toContain('Plan')
})

it('goes to the chapter it picked, and to a new session in the task', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ChapterMenu, { session: session('s1') })
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['chapters'])
			s.send(ChapterMenuMessage.ClickedChapterButton())
			expect(s.model.open).toBe(true)
			s.send(ChapterMenuMessage.PickedChapter({ sessionId: 's2' })).expectExact(GoToChapter)
			expect(s.model.open).toBe(false)
			s.resolve(GoToChapter, Component.noop)
			s.send(ChapterMenuMessage.ClickedChapterButton())
			s.send(ChapterMenuMessage.PickedNewSession()).expectExact(GoToNewSession)
			s.resolve(GoToNewSession, Component.noop)
		}),
	))

it('only closes when the session belongs to no task', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ChapterMenu, { session: session('s1', { task_id: null }) })
			s.send(ChapterMenuMessage.ClickedChapterButton())
			s.send(ChapterMenuMessage.PickedChapter({ sessionId: 's2' }))
			expect(s.model.open).toBe(false)
		}),
	))
