import { Html, HtmlServer } from '@effect/ui/html'
import { presetRange } from '@humanlayer/riptide-api-contract/api/metrics/range'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { type MetricsRange, type RangeBounds, todayKey } from './range'
import { RangeControls } from './RangeControls.ui'

const bounds: RangeBounds = {
	minDate: '2025-01-06',
	maxDate: '2025-08-04',
	floor: '2025-01-06',
	availablePresets: [4],
	empty: false,
}

const Demo = Html.component({
	name: 'RangeControlsDemo',
	props: Schema.Struct({ custom: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const today = todayKey()
		const range: MetricsRange = h.props.custom
			? { from: '2025-02-03', to: '2025-02-09', bucket: 'week' }
			: presetRange(4, today, 'week')
		return RangeControls(h, {
			range,
			bounds,
			overview: undefined,
			onRangeChange: () => undefined,
			onBucketChange: () => undefined,
		})
	},
})

const render = (custom: boolean) =>
	Effect.runPromise(HtmlServer.renderToHtml(Demo, { custom }).pipe(Effect.map(({ html }) => html)))

it('draws the bucket and preset groups, with a loading strip until the overview arrives', async () => {
	const html = await render(true)
	expect(html).toContain('aria-label="Bucket size"')
	expect(html).toContain('aria-label="Range preset"')
	expect(html).toContain('Crunching numbers...')
})

it('offers the Custom preset only while a dragged selection is active', async () => {
	expect(await render(true)).toContain('Custom range')
	expect(await render(false)).not.toContain('Custom range')
})
