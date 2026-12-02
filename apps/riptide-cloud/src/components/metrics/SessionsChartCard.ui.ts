import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { ChartEmptyState, ChartLoadingState } from '@humanlayer/ui/components/charts/chart-states.ui'
import { HorizontalBarChart } from '@humanlayer/ui/components/charts/horizontal-bar-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { ORPCError } from '@orpc/client'
import type { QueryObserverResult } from '@tanstack/query-core'
import { format } from 'date-fns'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { CaptureMetricCardError } from './MetricCardShell.ui'

type SessionsData = RiptideApiOutputs['metrics']['sessionsPerDay']

export const SessionsChartCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: Schema.Literals(['7d', '30d', '90d']),
})

const SessionsChartCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<SessionsData, unknown>>() },
})

// `SessionsChartCard(h, { props: { range, class? } })`. Fetches only the active range: an uncached range shows the loading
// state, a visited one returns from the query cache. Draw at most one per view, or give each its own `key`.
export const SessionsChartCard = Html.component({
	name: 'SessionsChartCard',
	props: SessionsChartCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<SessionsData, unknown>>()) }),
	message: SessionsChartCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('SessionsChartCard.query', [props.range], ([range]) =>
			apiQueryStream((api) =>
				api.queryClient.metrics.sessionsPerDay.queryOptions({
					input: { range, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => SessionsChartCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const error = model.result?.error
		if (error) {
			return Card(h, { class: cn('p-4', h.props.class) })
				.onMount(
					CaptureMetricCardError({
						error,
						component: 'SessionsChartCard',
						errorCode: error instanceof ORPCError && error.defined ? String(error.code) : 'unknown',
					}),
				)
				.children(
					CardHeader(h).children(
						CardTitle(h).children('Sessions Per Day'),
						CardDescription(h).children('Unable to load'),
					),
					CardContent(h).children(
						h.p
							.class('text-muted-foreground')
							.children('Something went wrong loading this chart. Please try again later.'),
					),
				)
		}

		const sessionsData = model.result?.data
		const isLoading = model.result === null || model.result.isLoading
		const startDateFormatted = sessionsData?.startDate ? format(sessionsData.startDate, 'EEEE MMM do') : undefined
		const endDateFormatted = sessionsData?.endDate ? format(sessionsData.endDate, 'EEEE MMM do') : undefined
		const isEmpty = sessionsData?.data.length === 0
		const data = sessionsData?.data ?? []

		return Card(h, { class: cn('p-4', h.props.class) }).children(
			CardHeader(h).children(
				CardTitle(h).children('Sessions Per Day'),
				CardDescription(h).children(
					startDateFormatted && endDateFormatted
						? `${startDateFormatted} - ${endDateFormatted}`
						: 'Loading...',
				),
			),
			CardContent(h).children(
				isEmpty
					? ChartEmptyState(h)
					: isLoading
						? ChartLoadingState(h)
						: HorizontalBarChart(h, {
								key: 'chart',
								props: {
									id: 'sessions-chart',
									data,
									xDataKey: 'date',
									yDataKeys: ['sessions'],
									roundedBars: false,
									barCategoryGap: '5%',
									config: { sessions: { label: 'Sessions', color: 'var(--chart-2)' } },
									showLegend: true,
									allowDecimals: false,
									yAxisHeadroom: 0.2,
								},
							}),
			),
		)
	},
})
