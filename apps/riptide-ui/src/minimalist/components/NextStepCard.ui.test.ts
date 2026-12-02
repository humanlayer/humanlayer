import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import type { Session } from '@humanlayer/db/tables/sessions'
import { Effect } from 'effect'
import { beforeEach, expect, it } from 'vitest'

import type { HostView } from '@/minimalist/lib/data.ui'

import { NextStepCard, NextStepCardMessage, StoreHidden } from './NextStepCard.ui'

const session = (id: string) =>
	// SAFETY: the card reads only these columns of a session.
	({
		id,
		task_id: 'task',
		host_id: 'host',
		working_directory: '/repo',
		created_at: 0n,
		next_step_suggestions: [
			{
				parsedAt: 0,
				extraction: {
					type: 'next_step_found',
					nextStepPrompt: 'use the rpi:create-plan skill for the task',
					nextStepSummary: 'Proceed to the plan',
					nextStepType: 'create-plan',
					taskReference: 'task',
				},
			},
		],
	}) as unknown as Session

const task = { id: 'task', workspace_id: null }
// SAFETY: the card reads only `online` of a host.
const host = { online: true } as HostView

const props = (id: string) => ({ session: session(id), task, host })

const render = (id: string) =>
	Effect.runPromise(HtmlServer.renderToHtml(NextStepCard, props(id)).pipe(Effect.map((result) => result.html)))

beforeEach(() => localStorage.clear())

it('draws the card with the step, and the shortcut on the button', async () => {
	const html = await render('a')
	expect(html).toContain('aria-label="Next step"')
	expect(html).toContain('Write the plan')
	expect(html).toContain('Starts a new session in this task')
	expect(html).toContain('⇧⌘⏎')
})

it('folds into a thin row for that session and opens again from it', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(NextStepCard, props('a'))
			expect(s.model.hidden).toBe(false)
			s.send(NextStepCardMessage.ClickedHide())
			expect(s.model.hidden).toBe(true)
			s.resolve(StoreHidden, Component.noop)
			s.send(NextStepCardMessage.ClickedShow())
			expect(s.model.hidden).toBe(false)
			s.resolve(StoreHidden, Component.noop)
		}).pipe(Effect.scoped),
	))

it('starts folded when that session was folded before, and not for another session', () => {
	localStorage.setItem('hl-min-next-step-hidden-a', 'true')
	expect(Story.start(NextStepCard, props('a')).model.hidden).toBe(true)
	expect(Story.start(NextStepCard, props('b')).model.hidden).toBe(false)
})
