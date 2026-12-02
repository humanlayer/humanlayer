import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'

import { isCompleteBucket } from './clientBuckets'
import { formatUsdCompact } from './kpis'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import { RankedSpendChart } from './RankedSpendChart.ui'
import { rankSpendSeries } from './spendRanking'
import { pivotModeBuckets } from './stageAttribution'

type ModeSpendData = RiptideApiOutputs['metrics']['modeSpendTrend']

export const ModeSpendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const ModeSpendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<ModeSpendData>>() },
})

// Token spend by workflow mode over the window, ranked, drawn by the same component as the stage card.
// `ModeSpendCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const ModeSpendCard = Html.component({
	name: 'ModeSpendCard',
	props: ModeSpendCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<ModeSpendData>>()) }),
	message: ModeSpendCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('ModeSpendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			apiQueryStream((api) =>
				api.queryClient.metrics.modeSpendTrend.queryOptions({
					input: { ...props.range, timezoneOffset: new Date().getTimezoneOffset() },
				}),
			).pipe(Stream.map((result) => ModeSpendCardMessage.ChangedQuery({ result }))),
		),
	],
	view: (h, model) => {
		const { range } = h.props
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading

		const timezoneOffset = new Date().getTimezoneOffset()
		// Complete buckets only: same rule as the stage and model cards.
		const isComplete = (bucketStart: string) =>
			isCompleteBucket(bucketStart, range.bucket, new Date(), timezoneOffset)
		const pivot = pivotModeBuckets(
			(data?.data ?? []).filter((cell) => isComplete(cell.bucketStart)),
			data?.startDate ?? '',
			data?.endDate ?? '',
			range.bucket,
		)
		const ranking = rankSpendSeries(
			pivot.rows.filter((row) => isComplete(String(row.bucketStart))),
			pivot.series,
		)

		return MetricCardShell(h, {
			class: h.props.class,
			title: 'Spend by workflow mode',
			question: 'Which kind of workflow is the spend running in?',
			captionSuffix: ranking.grandTotal > 0 ? ` · ${formatUsdCompact(ranking.grandTotal)} total` : undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'ModeSpendCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && ranking.rows.length === 0,
			infoNotes: [
				"Token spend over the window, one row per workflow mode (the task's stored type), ranked by spend. Bars are scaled to the largest mode, so they compare modes to each other rather than to the total.",
				'The sparkline is that mode’s spend per bucket, scaled to its own peak (marked) — it shows shape, not size.',
				'Mode is the stored workflow type on the task, so this is measured, not inferred.',
				'Spend on sessions without a task counts as freeform.',
				'Usage collection began in July 2026; earlier buckets read as empty, not as zero spend.',
				`The current ${range.bucket === 'week' ? 'week' : 'day'} is omitted until it completes — a partial bucket understates whatever is running right now.`,
			],
			children: RankedSpendChart(h, { ranking, bucket: range.bucket, labelHeader: 'Mode' }),
		})
	},
})
