import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import { MobileBreadcrumb, type MobileBreadcrumbProps } from './MobileBreadcrumb.ui'

const details = [
	{ label: 'Host', value: 'dex-macbook (a1b2c3)' },
	{ label: 'Directory', value: '/Users/dex/workspaces/syncopate', mono: true },
]

const draw = (props: typeof MobileBreadcrumbProps.Type) =>
	Effect.runPromise(HtmlServer.renderToHtml(MobileBreadcrumb, props)).then(({ html }) => html)

describe('MobileBreadcrumb', () => {
	test('draws a back button, the title and an offline host; details stay collapsed', async () => {
		const html = await draw({ title: 'Fix auth bug', isHostOffline: true, details, showBackButton: true })
		expect(html).toContain('Fix auth bug')
		expect(html).toContain('OFFLINE')
		expect(html).toContain('aria-label="Go back"')
		expect(html).toContain('aria-expanded="false"')
		expect(html).not.toContain('dex-macbook')
	})

	test('draws a plain title with no button, offline marker or details toggle', async () => {
		const html = await draw({ title: 'New Task' })
		expect(html).toContain('New Task')
		expect(html).not.toContain('OFFLINE')
		expect(html).not.toContain('Go back')
		expect(html).not.toContain('aria-expanded')
	})
})
