import { Html, HtmlServer } from '@effect/ui/html'
import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { UsageLimitBars as UsageLimitBarsReact } from './UsageLimitBars'
import { UsageLimitBars } from './UsageLimitBars.ui'
import { UsageLimitNotice as UsageLimitNoticeReact } from './UsageLimitNotice'
import { UsageLimitNotice } from './UsageLimitNotice.ui'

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
		['md rows', mixed, 'md'],
		['sm rows', mixed, 'sm'],
		['unsupported note', limits({}, false), 'md'],
	] as const)('%s match the React markup', async (_name, input, size) => {
		const html = await draw((h) => h.div.children(UsageLimitBars(h, { limits: input, size, class: 'extra' })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(UsageLimitBarsReact, { limits: input, size, className: 'extra' })),
		)
		expect(normalize(html)).toBe(normalize(react))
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
		['a warning', warning, false, 'Mac'],
		['a rejected window', rejected, false, null],
		['a parked session', rejected, true, 'Mac'],
		['a parked session whose limit reset', passed, true, null],
	] as const)(
		'%s matches the React markup, with and without a dismiss button',
		async (_name, input, parked, hostName) => {
			const html = await draw((h) =>
				h.div.children(
					UsageLimitNotice(h, { limits: input, hostName, parked, class: 'extra' }),
					UsageLimitNotice(h, { limits: input, hostName, parked, onDismiss: () => undefined as never }),
				),
			)
			const react = renderToStaticMarkup(
				createElement(
					'div',
					null,
					createElement(UsageLimitNoticeReact, { limits: input, hostName, parked, className: 'extra' }),
					createElement(UsageLimitNoticeReact, {
						limits: input,
						hostName,
						parked,
						onDismiss: () => undefined,
					}),
				),
			)
			expect(normalize(html)).toBe(normalize(react))
		},
	)

	test('draws nothing when nothing is constrained and the session is not parked', async () => {
		const html = await draw((h) => h.div.children(UsageLimitNotice(h, { limits: null, parked: false })))
		expect(normalize(html)).toBe('<div></div>')
	})
})
