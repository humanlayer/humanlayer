import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { isCompleteBucket } from './clientBuckets'
import { formatUsdCompact } from './kpis'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import { RankedSpendChart } from './RankedSpendChart.ui'
import { rankSpendSeries } from './spendRanking'
import { NO_STAGE_LABEL, pivotStageBuckets } from './stageAttribution'
import { stageSpendTrendStream } from './useStageSpendTrend.ui'

type StageSpendData = RiptideApiOutputs['metrics']['stageSpendTrend']

export const StageSpendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
})

const StageSpendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<StageSpendData>>() },
})

// Token spend by workflow stage over the window, ranked, one row per RPI stage.
// `StageSpendCard(h, { props: { range, class? } })`. Draw at most one per view, or give it a `key`.
export const StageSpendCard = Html.component({
	name: 'StageSpendCard',
	props: StageSpendCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<StageSpendData>>()) }),
	message: StageSpendCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('StageSpendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			stageSpendTrendStream(props.range).pipe(
				Stream.map((result) => StageSpendCardMessage.ChangedQuery({ result })),
			),
		),
	],
	view: (h, model) => {
		const { range } = h.props
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading

		const timezoneOffset = new Date().getTimezoneOffset()
		// The window total only counts complete buckets: a partial one would reorder the ranking, not just dent a bar.
		const isComplete = (bucketStart: string) =>
			isCompleteBucket(bucketStart, range.bucket, new Date(), timezoneOffset)
		const pivot = pivotStageBuckets(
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
			title: 'Spend by workflow stage',
			question: 'Where in the workflow does spend land?',
			captionSuffix: ranking.grandTotal > 0 ? ` · ${formatUsdCompact(ranking.grandTotal)} total` : undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'StageSpendCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && ranking.rows.length === 0,
			infoNotes: [
				'Token spend over the window, one row per RPI stage, ranked by spend. Bars are scaled to the largest stage, so they compare stages to each other rather than to the total.',
				'The sparkline is that stage’s spend per bucket, scaled to its own peak (marked) — it shows shape, not size. A stage whose whole window is under $1 draws a flat line instead.',
				"A session's stage is its most-progressed RPI label, recorded when the Skill was invoked — measured, not modelled. Sub-agent tokens count toward the parent session's stage.",
				`"${NO_STAGE_LABEL}" (muted) is spend on sessions that never invoked an RPI skill.`,
				'Usage collection began in July 2026; earlier buckets read as empty, not as zero spend.',
				`The current ${range.bucket === 'week' ? 'week' : 'day'} is omitted until it completes — a partial bucket understates whatever is running right now.`,
			],
			children: RankedSpendChart(h, { ranking, bucket: range.bucket, labelHeader: 'Stage' }),
		})
	},
})
