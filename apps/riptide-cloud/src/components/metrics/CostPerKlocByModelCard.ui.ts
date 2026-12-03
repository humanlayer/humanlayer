import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { ChartConfigUi } from '@humanlayer/ui/components/chart.ui'
import { InteractiveLineChart } from '@humanlayer/ui/components/charts/interactive-line-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { formatUsdRatio } from './kpis'
import { CHART_SIZE } from './MetricCardShell.ui'
import { MetricCardShell } from './MetricCardShell.ui'
import { disclosureNotes, modelLensFor, modelSeries, pivotModelTrend, rankModels } from './modelEfficiency'
import type { MetricsRange } from './range'
import { trailingCaption } from './trailingRatio'

type CostPerKlocByModelData = RiptideApiOutputs['metrics']['costPerKlocByModel']

export const CostPerKlocByModelCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
	// The page lens. kloc/commits re-denominate this chart client-side; the prs lens pins to kLOC with a disclosed note.
	lens: Schema.Literals(['commits', 'kloc', 'prs']),
})

const CostPerKlocByModelCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<CostPerKlocByModelData>>() },
})

// Cost per kLOC/commit split by model, with the disclosure notes of its attribution approximations in the info popover.
// `CostPerKlocByModelCard(h, { props: { range, lens, class? } })`. Draw at most one per view, or give it a `key`.
export const CostPerKlocByModelCard = Html.component({
	name: 'CostPerKlocByModelCard',
	props: CostPerKlocByModelCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<CostPerKlocByModelData>>()) }),
	message: CostPerKlocByModelCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('CostPerKlocByModelCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			apiQueryStream((api) =>
				api.queryClient.metrics.costPerKlocByModel.queryOptions({
					input: { ...props.range, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => CostPerKlocByModelCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const { range, lens } = h.props
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading
		const { modelLens, pinnedNote } = modelLensFor(lens)
		const title = modelLens === 'commits' ? 'Cost per commit by model' : 'Cost per kLOC by model'
		const question =
			modelLens === 'commits'
				? 'Which model lands commits cheapest?'
				: 'Which model gives the most code per dollar?'

		const ranking = rankModels(data?.data ?? [])
		const series = modelSeries(ranking.models)
		const trend = pivotModelTrend(
			data?.data ?? [],
			series,
			data?.startDate ?? '',
			data?.endDate ?? '',
			range.bucket,
			modelLens,
		)
		const caption = trailingCaption(range.bucket)

		const config: ChartConfigUi = Object.fromEntries(
			series.map((entry) => [entry.key, { label: entry.label, color: entry.color }]),
		)

		return MetricCardShell(h, {
			class: h.props.class,
			title,
			question,
			captionSuffix:
				[
					pinnedNote ? ' · $/PR can’t be split by model — showing $/kLOC' : '',
					caption ? ` · ${caption}` : '',
				].join('') || undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'CostPerKlocByModelCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && series.length === 0,
			infoNotes: [
				pinnedNote ?? '',
				...disclosureNotes(ranking, data?.coverage ?? [], trend.lowVolumeCells, modelLens, range.bucket),
				// This ratio chart plots the in-progress bucket (a partial ratio is a real reading), so it discloses "so far".
				`The current ${range.bucket === 'week' ? 'week' : 'day'} is still in progress — the last point can move as spend and commits arrive.`,
			],
			children: InteractiveLineChart(h, {
				key: 'chart',
				props: {
					id: 'cost-per-kloc-by-model-chart',
					data: trend.rows,
					xDataKey: 'bucketStart',
					yDataKeys: series.map((entry) => entry.key),
					config,
					valueFormat: (value) => formatUsdRatio(value),
					lineType: 'linear',
					showDots: range.bucket === 'week',
					className: CHART_SIZE,
				},
			}),
		})
	},
})
