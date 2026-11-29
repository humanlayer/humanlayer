import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { NextStepIndicator } from './NextStepIndicator.ui'

const refs = { virtualizerRef: { current: null }, parentRef: { current: null } }

const render = (props: Partial<Parameters<typeof HtmlServer.renderToHtml<typeof NextStepIndicator>>[1]>) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(NextStepIndicator, {
			nextStepEventIds: ['e1'],
			dismissedEventId: null,
			isRunning: false,
			isReadyForInput: true,
			...refs,
			...props,
		}).pipe(Effect.map(({ html }) => html)),
	)

it('shows the bar when the last next-step row is out of view, with the default label', async () => {
	const html = await render({})
	expect(html).toContain('opacity-100 translate-y-0')
	expect(html).toContain('absolute bottom-0 ')
	expect(html).toContain('Next Step Available')
})

it('prefers the override label, then the suffix label, and sits above the loading bar while running', async () => {
	expect(await render({ labelOverride: 'View: research', nextStepLabel: 'plan' })).toContain('View: research')
	expect(await render({ nextStepLabel: 'plan' })).toContain('Next: plan')
	expect(await render({ isRunning: true })).toContain('absolute bottom-8 ')
})

it('hides the bar when not ready, dismissed, or without a next-step event', async () => {
	const hidden = 'opacity-0 translate-y-full pointer-events-none'
	expect(await render({ isReadyForInput: false })).toContain(hidden)
	expect(await render({ dismissedEventId: 'e1' })).toContain(hidden)
	expect(await render({ nextStepEventIds: [] })).toContain(hidden)
})
