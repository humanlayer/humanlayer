import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { TokenUseByTaskCard } from './TokenUseByTaskCard.ui'

const range = { from: '2026-07-06', to: '2026-07-26', bucket: 'week' } as const

const render = (lens: 'tasks' | 'fanout', split: 'none' | 'agent' = 'none') =>
	Effect.runPromise(
		HtmlServer.renderToHtml(TokenUseByTaskCard, { range, lens, measure: 'tokens', split, search: '' }).pipe(
			Effect.map(({ html }) => html),
		),
	)

it('draws the lens toggle with the active lens pressed, and the split select', async () => {
	const html = await render('tasks')
	expect(html).toContain('Token use by task')
	expect(html).toMatch(/aria-pressed="true"[^>]*>Tasks</)
	expect(html).toMatch(/aria-pressed="false"[^>]*>Fan-out</)
	expect(html).toContain('aria-label="Split"')
})

it('disables the split select on the fan-out lens', async () => {
	const html = await render('fanout')
	expect(html).toMatch(/aria-label="Split"[^>]*disabled|disabled[^>]*aria-label="Split"/)
})
