import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { MetricCardShell } from './MetricCardShell.ui'

const Demo = Html.component({
	name: 'MetricCardShellDemo',
	props: Schema.Struct({
		error: Schema.Boolean,
		isLoading: Schema.Boolean,
		isEmpty: Schema.Boolean,
		startDate: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		MetricCardShell(h, {
			title: 'Spend',
			infoNotes: [],
			question: 'How much?',
			sentryComponent: 'Demo',
			startDate: h.props.startDate,
			endDate: h.props.startDate,
			error: h.props.error ? { code: 500 } : undefined,
			isLoading: h.props.isLoading,
			isEmpty: h.props.isEmpty,
			children: h.div.attr('data-testid', 'chart'),
		}),
})

const render = (props: { error?: boolean; isLoading?: boolean; isEmpty?: boolean; startDate?: string }) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(Demo, { error: false, isLoading: false, isEmpty: false, ...props }).pipe(
			Effect.map(({ html }) => html),
		),
	)

it('shows the chart, with Loading... in the caption until both dates exist', async () => {
	const html = await render({})
	expect(html).toContain('data-testid="chart"')
	expect(html).toContain('How much? Loading...')
})

it('formats the caption range once the dates arrive', async () => {
	expect(await render({ startDate: '2025-08-04' })).toContain('How much? Aug 4th - Aug 4th')
})

it('shows the loading state, then the empty state, over the chart', async () => {
	expect(await render({ isLoading: true })).toContain('Crunching numbers...')
	expect(await render({ isEmpty: true })).toContain('No data available')
	expect(await render({ isEmpty: true, isLoading: true })).toContain('No data available')
})

it('shows only the error card when the query failed', async () => {
	const html = await render({ error: true })
	expect(html).toContain('Unable to load')
	expect(html).not.toContain('data-testid="chart"')
})
