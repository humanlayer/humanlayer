import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { AttributionWarmUp } from './AttributionWarmUp.ui'

const Demo = Html.component({
	name: 'AttributionWarmUpDemo',
	props: Schema.Struct({ attributed: Schema.Boolean, unlocks: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AttributionWarmUp(h, {
			coverageStart: h.props.attributed ? new Date(2025, 7, 3) : null,
			unlocksOn: h.props.unlocks ? new Date(2025, 7, 4) : null,
			historyDays: 182,
		}),
})

const render = (props: { attributed: boolean; unlocks: boolean }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Demo, props).pipe(Effect.map(({ html }) => html)))

it('says nothing has been attributed when there is no coverage start', async () => {
	const html = await render({ attributed: false, unlocks: false })
	expect(html).toContain('Waiting for the first attributed commit')
	expect(html).toContain('up to 182 days')
})

it('names the day attribution began, and the day the dashboard opens when it is known', async () => {
	const withDate = await render({ attributed: true, unlocks: true })
	expect(withDate).toContain('Attribution started on August 3rd')
	expect(withDate).toContain('on August 4th')
	const withoutDate = await render({ attributed: true, unlocks: false })
	expect(withoutDate).toContain('as soon as a whole day of output has been attributed')
})
