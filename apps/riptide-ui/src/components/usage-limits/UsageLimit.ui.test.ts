import { Html, HtmlServer } from '@effect/ui/html'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { USAGE_LIMITS_UNSUPPORTED_COPY } from './usage-limit-presentation'
import { UsageLimitBars } from './UsageLimitBars.ui'
import { limitReachedCopy, UsageLimitNotice } from './UsageLimitNotice.ui'

const HOUR = 3_600_000

const draw = (view: (h: Html.H<never>) => ReturnType<Html.H<never>['div']['children']>) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(
			Html.component({ name: 'Demo', model: Schema.Struct({}), message: Schema.Never }).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) => view(h),
			}),
			{},
		),
	).then(({ html }) => html)

// Compare the DOM, not the serialisation: attribute order and style spelling differ and mean nothing.
const normalize = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	for (const element of template.content.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value.replace(/;$/, '')))
	}
	return template.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const limits = (windows: ClaudeUsageLimits['windows'], available = true): ClaudeUsageLimits => ({
	checked_at: 1_700_000_000_000,
	available,
	subscription_type: 'max',
	windows,
})

const future = Date.now() + 3 * HOUR
const past = Date.now() - HOUR

const mixed = limits({
	five_hour: { used_percent: 91.4, resets_at: future, status: 'allowed' },
	seven_day: { used_percent: 100, resets_at: future + 48 * HOUR, status: 'rejected' },
	seven_day_opus: { used_percent: 40, resets_at: past, status: 'allowed' },
	'model:haiku': { used_percent: 12, resets_at: null, status: 'allowed' },
})

describe('UsageLimitBars', () => {
	test.each([
		['md rows', 'md', 'five_hour' as const],
		['sm rows', 'sm', '5h' as const],
	] as const)('%s draw one progress bar per window', async (_name, size, label) => {
		const html = await draw((h) => h.div.children(UsageLimitBars(h, { limits: mixed, size, class: 'extra' })))
		const dom = document.createElement('div')
		dom.innerHTML = html
		expect(dom.querySelectorAll('[role="progressbar"]')).toHaveLength(4)
		expect(dom.querySelector('.extra')).not.toBeNull()
		expect(dom.textContent).toContain(size === 'sm' ? label : '5-hour')
		expect(dom.textContent).toContain('reset')
	})

	test('an unsupported host draws the unsupported note', async () => {
		const html = await draw((h) => h.div.children(UsageLimitBars(h, { limits: limits({}, false), size: 'md' })))
		expect(html).toContain(USAGE_LIMITS_UNSUPPORTED_COPY)
		expect(html).not.toContain('progressbar')
	})

	test('draws nothing without limits or windows', async () => {
		const html = await draw((h) =>
			h.div.children(UsageLimitBars(h, { limits: null }), UsageLimitBars(h, { limits: limits({}) })),
		)
		expect(normalize(html)).toBe('<div></div>')
	})
})

describe('UsageLimitNotice', () => {
	const warning = limits({ five_hour: { used_percent: 90, resets_at: future, status: 'allowed' } })
	const rejected = limits({ five_hour: { used_percent: 100, resets_at: future, status: 'rejected' } })
	const passed = limits({ five_hour: { used_percent: 100, resets_at: past, status: 'rejected' } })

	test.each([
		['a warning', warning, false, 'Mac', 'Approaching the'],
		['a rejected window', rejected, false, null, 'Usage limit reached'],
		['a parked session', rejected, true, 'Mac', 'Usage limit reached on Mac'],
		['a parked session whose limit reset', passed, true, null, 'Usage limit reset'],
	] as const)(
		'%s draws its title, with and without a dismiss button',
		async (_name, input, parked, hostName, title) => {
			const html = await draw((h) =>
				h.div.children(
					UsageLimitNotice(h, { limits: input, hostName, parked }),
					UsageLimitNotice(h, { limits: input, hostName, parked, onDismiss: () => undefined as never }),
				),
			)
			const dom = document.createElement('div')
			dom.innerHTML = html
			const notices = dom.querySelectorAll('[role="status"]')
			expect(notices).toHaveLength(2)
			for (const notice of notices) expect(notice.textContent).toContain(title)
			expect(notices[0]?.querySelector('[aria-label="Dismiss"]')).toBeNull()
			expect(notices[1]?.querySelector('[aria-label="Dismiss"]')).not.toBeNull()
		},
	)

	test('a reached limit draws the copy of limitReachedCopy', async () => {
		const copy = limitReachedCopy({ limits: rejected, parked: true, where: ' on Mac' })
		const html = await draw((h) =>
			h.div.children(UsageLimitNotice(h, { limits: rejected, hostName: 'Mac', parked: true })),
		)
		expect(html).toContain(copy.title)
		expect(html).toContain(copy.body)
	})

	test('draws nothing when nothing is constrained and the session is not parked', async () => {
		const html = await draw((h) => h.div.children(UsageLimitNotice(h, { limits: null, parked: false })))
		expect(normalize(html)).toBe('<div></div>')
	})
})
