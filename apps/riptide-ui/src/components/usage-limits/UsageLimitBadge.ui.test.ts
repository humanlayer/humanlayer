import { HtmlServer } from '@effect/ui/html'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { UsageLimitBadge } from './UsageLimitBadge.ui'

const render = (props: Parameters<typeof HtmlServer.renderToHtml<typeof UsageLimitBadge>>[1]) =>
	Effect.runPromise(HtmlServer.renderToHtml(UsageLimitBadge, props).pipe(Effect.map(({ html }) => html)))

const limits = (windows: ClaudeUsageLimits['windows']): ClaudeUsageLimits => ({
	checked_at: 1_700_000_000_000,
	available: true,
	subscription_type: 'max',
	windows,
})

const future = Date.now() + 3_600_000

it('draws nothing without a constrained window', async () => {
	expect(await render({ limits: null })).not.toContain('data-slot')
	expect(await render({ limits: limits({}) })).not.toContain('data-slot')
})

it('shows the most constrained window as a focusable badge with a tooltip of every window', async () => {
	const html = await render({
		limits: limits({
			five_hour: { used_percent: 91.4, resets_at: future, status: 'allowed' },
			seven_day: { used_percent: 100, resets_at: future + 3_600_000, status: 'rejected' },
		}),
		hostName: 'Mac',
		className: 'extra',
	})
	expect(html).toContain('data-slot="tooltip-trigger"')
	expect(html).toContain('tabindex="0"')
	expect(html).toContain('usage limit')
	expect(html).toContain('border-[var(--terminal-error)]')
	expect(html).toContain('extra')
	expect(html).toContain('lucide-gauge')
	expect(html).toContain('Claude usage on Mac')
	expect(html).toContain('role="progressbar"')
})

it('uses the warning tone below the rejected severity, and leaves the host out when unnamed', async () => {
	const html = await render({
		limits: limits({ five_hour: { used_percent: 91.4, resets_at: future, status: 'allowed' } }),
	})
	expect(html).toContain('border-[var(--terminal-warning)]')
	expect(html).not.toContain(' on ')
})
