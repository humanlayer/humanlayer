import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { DateRangeSelector } from '@humanlayer/ui/components/charts/date-range-selector.ui'
import { WeekRangeSelector } from '@humanlayer/ui/components/charts/week-range-selector.ui'
import { Schema } from 'effect'

import { ActiveUsersChartsCard } from '@/components/metrics/ActiveUsersChartsCard.ui'
import { DauChartCard } from '@/components/metrics/DauChartCard.ui'
import { SessionsChartCard } from '@/components/metrics/SessionsChartCard.ui'
import { SessionsPerWeekCard } from '@/components/metrics/SessionsPerWeekCard.ui'
import { WauChartCard } from '@/components/metrics/WauChartCard.ui'

const MetricsRouteMessage = UiSchema.TaggedEnum({
	// The selector reports '' when the pressed item is toggled off; the page keeps the range it had.
	ChangedRange: { range: Schema.Literals(['7d', '30d', '90d', '']) },
	ChangedWeeks: { weeks: Schema.Literals([4, 8, 12]) },
})

// The route's page (`routes/metrics.tsx`'s `MetricsPage`): the team metrics charts with their daily and weekly range pickers.
export const MetricsRoute = Html.component({
	name: 'MetricsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		range: Schema.Literals(['7d', '30d', '90d']),
		weeks: Schema.Literals([4, 8, 12]),
	}),
	message: MetricsRouteMessage,
}).make({
	init: () => ({ range: '7d' as const, weeks: 8 as const }),
	update: {
		ChangedRange: ($, { range }) => (range === '' ? $ : $.evolve({ range })),
		ChangedWeeks: ($, { weeks }) => $.evolve({ weeks }),
	},
	view: (h, model) =>
		h.div.class('flex flex-col gap-6 p-6 min-h-0 grow overflow-auto').children(
			h.div.class('flex items-center justify-between').children(
				h.h1.class('text-2xl font-semibold').children('Team Metrics'),
				h.div.class('flex flex-row flex-wrap items-center gap-6').children(
					h.div.class('flex items-center gap-3').children(
						h.span.class('text-sm text-muted-foreground whitespace-nowrap').children('Daily Charts'),
						DateRangeSelector(h, {
							value: model.range,
							onChange: (range) => MetricsRouteMessage.ChangedRange({ range }),
						}),
					),
					h.div.class('flex items-center gap-3').children(
						h.span.class('text-sm text-muted-foreground whitespace-nowrap').children('Weekly Charts'),
						WeekRangeSelector(h, {
							value: model.weeks,
							onChange: (weeks) => MetricsRouteMessage.ChangedWeeks({ weeks }),
						}),
					),
				),
			),
			h.div
				.class('grid gap-6 md:grid-cols-2 lg:grid-cols-4')
				.children(
					WauChartCard(h, { props: { weeks: model.weeks } }),
					SessionsPerWeekCard(h, { props: { weeks: model.weeks } }),
					DauChartCard(h, { props: { range: model.range } }),
					SessionsChartCard(h, { props: { range: model.range } }),
				),
			ActiveUsersChartsCard(h, { props: { weeks: model.weeks } }),
		),
})
