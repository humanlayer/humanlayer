import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import { MobileEffortSelector } from './MobileEffortSelector.ui'
import { MobileHostSelector } from './MobileHostSelector.ui'

describe('MobileEffortSelector', () => {
	test('draws nothing while closed', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(MobileEffortSelector, { open: false, value: 'high', levels: ['low', 'high'] }),
		)
		expect(html).not.toContain('Reasoning Effort')
	})

	test('lists the levels and marks the selected one', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(MobileEffortSelector, { open: true, value: 'high', levels: ['low', 'high'] }),
		)
		expect(html).toContain('Reasoning Effort')
		expect(html).toContain('>low<')
		expect(html.match(/border-\[var\(--terminal-accent\)\]/g)?.length).toBe(1)
		expect(html).toContain('lucide-check')
	})
})

describe('MobileHostSelector', () => {
	test('lists the hosts and marks the selected one', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(MobileHostSelector, {
				open: true,
				value: 'b',
				options: [
					{ key: 'a', value: 'a', label: 'Laptop' },
					{ key: 'b', value: 'b', label: 'Desktop' },
				],
			}),
		)
		expect(html).toContain('Select Host')
		expect(html).toContain('>Laptop<')
		expect(html).toContain('>Desktop<')
		expect(html.match(/lucide-check/g)?.length).toBe(1)
	})
})
