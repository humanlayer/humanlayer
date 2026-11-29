import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { FakeMacTrafficLights as FakeMacTrafficLightsReact } from '../dev/FakeMacTrafficLights'
import { FakeMacTrafficLights } from '../dev/FakeMacTrafficLights.ui'
import { HostActiveSessions } from './HostActiveSessions.ui'
import {
	HostMeter as HostMeterReact,
	HostPressureNotice as HostPressureNoticeReact,
	HostStatBar as HostStatBarReact,
} from './HostStatsMeters'
import { HostMeter, HostPressureNotice, HostStatBar } from './HostStatsMeters.ui'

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

describe('host stats meters', () => {
	test('HostMeter matches the React markup', async () => {
		const html = await draw((h) => h.div.children(HostMeter(h, { label: 'cpu', pct: 130, level: 'crit' })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(HostMeterReact, { label: 'cpu', pct: 130, level: 'crit' })),
		)
		expect(normalize(html)).toBe(normalize(react))
	})

	test('HostStatBar matches the React markup with a sparkline and a note', async () => {
		const input = {
			label: 'mem',
			value: '71%',
			pct: 71,
			level: 'warn',
			selfPct: 20,
			spark: [10, 50, 95],
			sparkCriticalAt: 90,
		} as const
		const html = await draw((h) => h.div.children(HostStatBar(h, { ...input, sub: 'a note' })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(HostStatBarReact, { ...input, sub: 'a note' })),
		)
		expect(normalize(html)).toBe(normalize(react))
	})

	test('HostPressureNotice matches the React markup with actions', async () => {
		const html = await draw((h) =>
			h.div.children(
				HostPressureNotice(h, {
					title: 'Low',
					detail: 'Details',
					level: 'crit',
					actions: [h.button.children('Go')],
				}),
			),
		)
		const react = renderToStaticMarkup(
			createElement(
				'div',
				null,
				createElement(HostPressureNoticeReact, {
					title: 'Low',
					detail: 'Details',
					level: 'crit',
					actions: createElement('button', null, 'Go'),
				}),
			),
		)
		expect(normalize(html)).toBe(normalize(react))
	})

	test('FakeMacTrafficLights matches the React markup', async () => {
		const html = await draw((h) => h.div.children(FakeMacTrafficLights(h)))
		const react = renderToStaticMarkup(createElement('div', null, createElement(FakeMacTrafficLightsReact)))
		expect(normalize(html)).toBe(normalize(react))
	})

	test('HostActiveSessions with no sessions draws the summary row', async () => {
		const { html } = await Effect.runPromise(HtmlServer.renderToHtml(HostActiveSessions, { sessionCount: 0 }))
		expect(html).toContain('No active sessions')
		expect(html).toContain('mt-3 flex items-center gap-1 text-muted-foreground')
	})
})
