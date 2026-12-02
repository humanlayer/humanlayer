import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { FilterDropdown } from './FilterDropdown.ui'

const Demo = Html.component({
	name: 'FilterDropdownDemo',
	props: Schema.Struct({ selected: Schema.Array(Schema.String) }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		FilterDropdown(h, {
			parent: h.div,
			noun: 'model',
			options: ['opus', 'sonnet'],
			selected: h.props.selected,
			onChange: () => undefined,
		}),
})

const render = (selected: ReadonlyArray<string>) =>
	Effect.runPromise(HtmlServer.renderToHtml(Demo, { selected }).pipe(Effect.map(({ html }) => html)))

it('labels the trigger with the plural noun, or with how many are selected', async () => {
	expect(await render([])).toContain('Models')
	expect(await render(['opus'])).toContain('1 model')
	expect(await render(['opus', 'sonnet'])).toContain('2 models')
})

it('lists a selected value that has left the options, so it can be cleared', async () => {
	const html = await render(['gone'])
	expect(html).toContain('gone')
	expect(html).toContain('Clear filter')
})
