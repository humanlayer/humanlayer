import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { ChartConfigUi } from '@humanlayer/ui/components/chart.ui'
import { InteractiveAreaChart } from '@humanlayer/ui/components/charts/interactive-area-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { OTHER_SERIES_KEY, pivotBucketStacks } from './bucketStacks'
import { isCompleteBucket } from './clientBuckets'
import { formatUsdCompact, formatUsdExact } from './kpis'
import { CHART_SIZE } from './MetricCardShell.ui'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'

type ModelSpendData = RiptideApiOutputs['metrics']['modelSpendTrend']

/** Series beyond the top 5 by range spend fold into a named "other" band. */
const MAX_MODEL_SERIES = 5

export const ModelSpendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const ModelSpendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<ModelSpendData>>() },
})

// Token spend stacked by model, one band per bucket; the top 5 models by range spend, the rest folded into "other".
// `ModelSpendCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const ModelSpendCard = Html.component({
	name: 'ModelSpendCard',
	props: ModelSpendCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<ModelSpendData>>()) }),
	message: ModelSpendCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('ModelSpendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			apiQueryStream((api) =>
				api.queryClient.metrics.modelSpendTrend.queryOptions({
					input: { ...props.range, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => ModelSpendCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const { range } = h.props
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading

		const timezoneOffset = new Date().getTimezoneOffset()
		// Absolute totals only plot complete buckets, filtered BEFORE the pivot so the top-5 ranking and the "other" fold
		// only count spend the chart draws. The row filter after drops the dense all-zero row the pivot adds for that bucket.
		const isComplete = (bucketStart: string) =>
			isCompleteBucket(bucketStart, range.bucket, new Date(), timezoneOffset)
		const pivot = pivotBucketStacks(
			(data?.data ?? [])
				.filter((cell) => isComplete(cell.bucketStart))
				.map((cell) => ({
					bucketStart: cell.bucketStart,
					name: cell.model,
					value: cell.costUsd,
				})),
			data?.startDate ?? '',
			data?.endDate ?? '',
			range.bucket,
			MAX_MODEL_SERIES,
		)
		const { series, droppedNames } = pivot
		const rows = pivot.rows.filter((row) => isComplete(String(row.bucketStart)))

		const config: ChartConfigUi = Object.fromEntries(
			series.map((entry, index) => [
				entry.key,
				{
					label: entry.label,
					color:
						entry.key === OTHER_SERIES_KEY
							? 'var(--color-muted-foreground)'
							: `var(--chart-${(index % 5) + 1})`,
				},
			]),
		)

		return MetricCardShell(h, {
			class: h.props.class,
			title: 'Model spend over time',
			question: 'Where is the money going, and is the mix shifting?',
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'ModelSpendCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && series.length === 0,
			infoNotes: [
				`${range.bucket === 'week' ? 'Weekly' : 'Daily'} token spend, stacked by model — the top edge is total spend for the bucket.`,
				'Each usage row carries its own model, so every dollar lands under the model that billed it.',
				`The current ${range.bucket === 'week' ? 'week' : 'day'} is omitted until it completes — a partial total plotted next to full ones reads as a collapse.`,
				droppedNames.length > 0
					? `The "other" band folds ${droppedNames.length} smaller model${droppedNames.length === 1 ? '' : 's'}: ${droppedNames.join(', ')}.`
					: '',
			],
			children: InteractiveAreaChart(h, {
				key: 'chart',
				props: {
					id: 'model-spend-chart',
					data: rows,
					xDataKey: 'bucketStart',
					yDataKeys: series.map((entry) => entry.key),
					config,
					stacked: true,
					lineType: 'linear',
					valueFormat: formatUsdExact,
					tickFormat: formatUsdCompact,
					className: CHART_SIZE,
				},
			}),
		})
	},
})
