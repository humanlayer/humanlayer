import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { MetricsKpiRow } from './MetricsKpiRow.ui'

it('draws one skeleton card per lens until the scatter query answers', async () => {
	const { html } = await Effect.runPromise(
		HtmlServer.renderToHtml(MetricsKpiRow, {
			range: { from: '2025-08-04', to: '2025-08-31', bucket: 'week' },
			lenses: ['commits', 'kloc'],
			lens: 'kloc',
		}),
	)
	expect(html.match(/data-slot="skeleton"/g)).toHaveLength(6)
	expect(html).toContain('sm:grid-cols-2')
})
