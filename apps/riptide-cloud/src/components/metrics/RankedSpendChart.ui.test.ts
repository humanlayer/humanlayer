import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { RankedSpendChart } from './RankedSpendChart.ui'
import type { SpendRanking } from './spendRanking'

const ranking: SpendRanking = {
	rows: [
		{
			key: 'plan',
			label: 'plan',
			color: '#123456',
			total: 100,
			share: 0.8,
			barFraction: 1,
			values: [10, 90],
			peakIndex: 1,
			peak: 90,
			activeBuckets: 2,
		},
		{
			key: 'ship',
			label: 'ship',
			color: '#654321',
			total: 0.07,
			share: 0.0005,
			barFraction: 0.0007,
			values: [0.07],
			peakIndex: 0,
			peak: 0.07,
			activeBuckets: 0,
		},
	],
	buckets: ['2025-08-04', '2025-08-11'],
	grandTotal: 100.07,
}

const Demo = Html.component({
	name: 'RankedSpendChartDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => RankedSpendChart(h, { ranking, bucket: 'week', labelHeader: 'Stage' }),
})

const render = () => Effect.runPromise(HtmlServer.renderToHtml(Demo, {}).pipe(Effect.map(({ html }) => html)))

it('draws one focusable row per series with a bar that is never narrower than a pixel', async () => {
	const html = await render()
	expect(html.match(/tabindex="0"/g)?.length).toBe(2)
	expect(html).toContain('>Stage<')
	expect(html).toContain('width:max(1px, 0.1%)')
})
