import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { SESSION_COST_BADGE_ACCESSIBLE_NAME, SessionCostBadge } from './SessionCostBadge.ui'

const render = (props: Parameters<typeof HtmlServer.renderToHtml<typeof SessionCostBadge>>[1]) =>
	Effect.runPromise(HtmlServer.renderToHtml(SessionCostBadge, props).pipe(Effect.map(({ html }) => html)))

it('draws nothing without a cost, and draws a zero cost', async () => {
	expect(await render({ totalCostUsd: null })).not.toContain('data-slot')
	const zero = await render({ totalCostUsd: 0 })
	expect(zero).toContain('>$0.000<')
	expect(zero).not.toContain('Session Total')
})

it('draws the cost as a badge button with the breakdown in its tooltip', async () => {
	const html = await render({
		totalCostUsd: 1.234,
		modelUsage: { 'claude-sonnet-5': { input_tokens: 25000, output_tokens: 8000, cache_read_input_tokens: 5000 } },
	})
	expect(html).toContain(`aria-label="${SESSION_COST_BADGE_ACCESSIBLE_NAME}"`)
	expect(html).toContain('data-slot="tooltip-trigger"')
	expect(html).toContain('Session Cost: $1.234')
	expect(html).toContain('Session Total')
	expect(html).toContain('claude-sonnet-5')
	expect(html).toContain('Total Tokens: 38,000')
})

it('reads the model usage from a string, as Electric syncs it', async () => {
	const html = await render({
		totalCostUsd: 0.05,
		modelUsage: JSON.stringify({ m: { input_tokens: 1500, output_tokens: 500 } }),
	})
	expect(html).toContain('Total Tokens: 2,000')
})
