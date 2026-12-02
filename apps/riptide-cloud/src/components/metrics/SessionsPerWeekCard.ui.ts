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

type SessionsPerWeekData = RiptideApiOutputs['metrics']['sessionsPerWeek']

export const SessionsPerWeekCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	weeks: Schema.Literals([4, 8, 12]),
})

const SessionsPerWeekCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<SessionsPerWeekData>>() },
})

// `SessionsPerWeekCard(h, { props: { weeks, class? } })`. Fetches only the active range: an uncached range shows the loading
// state, a visited one returns from the query cache. Draw at most one per view, or give each its own `key`.
export const SessionsPerWeekCard = Html.component({
	name: 'SessionsPerWeekCard',
	props: SessionsPerWeekCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<SessionsPerWeekData>>()) }),
	message: SessionsPerWeekCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('SessionsPerWeekCard.query', [props.weeks], ([weeks]) =>
			apiQueryStream((api) =>
				api.queryClient.metrics.sessionsPerWeek.queryOptions({
					input: { weeks, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => SessionsPerWeekCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const error = model.result?.error
		if (error) {
			return Card(h, { class: cn('p-4', h.props.class) })
				.onMount(
					CaptureMetricCardError({
						error,
						component: 'SessionsPerWeekCard',
						errorCode: error instanceof ORPCError && error.defined ? String(error.code) : 'unknown',
					}),
				)
				.children(
					CardHeader(h).children(
						CardTitle(h).children('Sessions per Week'),
						CardDescription(h).children('Unable to load'),
					),
					CardContent(h).children(
						h.p
							.class('text-muted-foreground')
							.children('Something went wrong loading this chart. Please try again later.'),
					),
				)
		}

		const chartData = model.result?.data
		const isLoading = model.result === null || model.result.isLoading
		const startDateFormatted = chartData?.startDate ? format(chartData.startDate, 'EEEE MMM do') : undefined
		const endDateFormatted = chartData?.endDate ? format(chartData.endDate, 'EEEE MMM do') : undefined
		const isEmpty = chartData?.data.length === 0
		const data = chartData?.data ?? []

		return Card(h, { class: cn('p-4', h.props.class) }).children(
			CardHeader(h).children(
				CardTitle(h).children('Sessions per Week'),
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
									id: 'sessions-per-week-chart',
									data,
									xDataKey: 'weekStart',
									yDataKeys: ['sessions'],
									roundedBars: false,
									barCategoryGap: '10%',
									config: { sessions: { label: 'Sessions', color: 'var(--chart-3)' } },
									showLegend: true,
									allowDecimals: false,
									yAxisHeadroom: 0.2,
								},
							}),
			),
		)
	},
})
