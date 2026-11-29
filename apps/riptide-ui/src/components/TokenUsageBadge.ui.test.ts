import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { TokenUsageBadge } from './TokenUsageBadge.ui'

const render = (props: Parameters<typeof HtmlServer.renderToHtml<typeof TokenUsageBadge>>[1]) =>
	Effect.runPromise(HtmlServer.renderToHtml(TokenUsageBadge, props).pipe(Effect.map(({ html }) => html)))

it('draws nothing without a token count, and draws a zero count', async () => {
	expect(await render({ contextWindowLimit: 968000 })).not.toContain('data-slot')
	const zero = await render({ contextWindowTokens: 0, contextWindowLimit: 968000, model: 'claude-sonnet-5' })
	expect(zero).toContain('0/968,000 (0%)')
})

it('shows the percentage, and the success color below the warning mark', async () => {
	const html = await render({ contextWindowTokens: 242000, contextWindowLimit: 968000, model: 'claude-sonnet-5' })
	expect(html).toContain('data-slot="tooltip-trigger"')
	expect(html).toContain('242,000/968,000 (25%)')
	expect(html).toContain('text-[var(--terminal-success)]')
	expect(html).not.toContain('lucide-circle-alert')
})

it('uses the warning color and the warning line from 60 percent', async () => {
	const html = await render({ contextWindowTokens: 629200, contextWindowLimit: 968000, model: 'claude-sonnet-5' })
	expect(html).toContain('text-[var(--terminal-warning)]')
	expect(html).toContain('Warning: Approaching context limit')
})

it('goes destructive with an alert icon from 90 percent', async () => {
	const html = await render({ contextWindowTokens: 890560, contextWindowLimit: 968000, model: 'claude-sonnet-5' })
	expect(html).toContain('bg-destructive')
	expect(html).toContain('lucide-circle-alert')
})

it('condenses the counts', async () => {
	const html = await render({
		contextWindowTokens: 45_231,
		contextWindowLimit: 168_000,
		model: 'claude-sonnet-5',
		condensed: true,
	})
	expect(html).toContain('45k/168k')
	expect(html).not.toContain('(27%)')
})
