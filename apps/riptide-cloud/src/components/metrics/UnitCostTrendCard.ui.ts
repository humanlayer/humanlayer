import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { ChartConfigUi } from '@humanlayer/ui/components/chart.ui'
import { InteractiveLineChart } from '@humanlayer/ui/components/charts/interactive-line-chart.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'

import { formatUsdRatio } from './kpis'
import { LENS_DEFINITIONS } from './lenses'
import { CHART_SIZE } from './MetricCardShell.ui'
import { MetricCardShell } from './MetricCardShell.ui'
import type { MetricsRange } from './range'
import { trailingCaption, TRAILING_WINDOW_DAYS } from './trailingRatio'
import { currentBucketSoFar, formatTrendSummary, gapSummary, latestCompleteBucket, toTrendRows } from './unitCostTrend'
import { unitCostTrendStream } from './useUnitCostTrend.ui'

type UnitCostTrendData = RiptideApiOutputs['metrics']['unitCostTrend']

export const UnitCostTrendCardProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
	// The active lens: decides which denominator the bucketed spend divides by.
	lens: Schema.Literals(['commits', 'kloc', 'prs']),
})

const UnitCostTrendCardMessage = UiSchema.TaggedEnum({
	ChangedQuery: { result: opaque<QueryObserverResult<UnitCostTrendData>>() },
})

// The active lens's unit-cost ratio through time, the same number as the selected KPI card, as a trend. One query carries
// all three denominators, so switching lenses re-divides client-side with no refetch.
// `UnitCostTrendCard(h, { props: { range, lens, class? } })`. Draw at most one per view, or give it a `key`.
export const UnitCostTrendCard = Html.component({
	name: 'UnitCostTrendCard',
	props: UnitCostTrendCardProps,
	model: Schema.Struct({ result: Schema.NullOr(opaque<QueryObserverResult<UnitCostTrendData>>()) }),
	message: UnitCostTrendCardMessage,
}).make({
	init: () => ({ result: null }),
	update: {
		ChangedQuery: ($, { result }) => $.evolve({ result }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('UnitCostTrendCard.query', [props.range.from, props.range.to, props.range.bucket], () =>
			unitCostTrendStream(props.range).pipe(
				Stream.map((result) => UnitCostTrendCardMessage.ChangedQuery({ result })),
			),
		),
	],
	view: (h, model) => {
		const { range, lens } = h.props
		const data = model.result?.data
		const isLoading = model.result === null || model.result.isLoading
		const definition = LENS_DEFINITIONS[lens]
		const daily = range.bucket === 'day'

		const rows = toTrendRows(data?.data ?? [], lens, range.bucket)
		// Both figures under the title describe different buckets, and the bucket keys are client-local.
		const timezoneOffset = new Date().getTimezoneOffset()
		const complete = latestCompleteBucket(rows, range.bucket, new Date(), timezoneOffset)
		const soFar = currentBucketSoFar(rows, range.bucket, new Date(), timezoneOffset)
		const summary = formatTrendSummary(complete, soFar, lens, range.bucket)
		const caption = trailingCaption(range.bucket)

		const config: ChartConfigUi = {
			value: { label: definition.kpiLabel, color: 'var(--chart-1)' },
		}

		return MetricCardShell(h, {
			class: h.props.class,
			title: definition.trendTitle,
			question: definition.trendQuestion,
			captionSuffix: caption ? ` · ${caption}` : undefined,
			startDate: data?.startDate,
			endDate: data?.endDate,
			sentryComponent: 'UnitCostTrendCard',
			error: model.result?.error,
			isLoading,
			isEmpty: !isLoading && rows.every((row) => row.value === null),
			infoNotes: [
				daily
					? `Each point is spend ÷ output over the ${TRAILING_WINDOW_DAYS} days ending that day, each summed before dividing. A same-day ratio would divide one day's money by one day's merges — spend is recorded as it happens, output lands days later in a lump — so it swings on merge timing rather than on efficiency.`
					: 'Weekly spend ÷ weekly output, each summed before dividing — the same ratio as the selected KPI card, per week.',
				daily
					? 'On the last day of a week the trailing value equals that week’s weekly figure, so the daily and weekly views agree wherever they can be compared.'
					: '',
				daily
					? 'The six days before the range are read to make the first point a whole window, and are never plotted.'
					: '',
				`The final point is the current ${daily ? 'day' : 'week'} in progress; the figure under the title names what it quotes.`,
				'Commits known to be human-authored are excluded from the LOC and commit denominators (spend is agent-only); unattributed legacy commits stay. PRs carry no attribution, so $/PR has no such exclusion.',
				`${daily ? 'Windows' : 'Weeks'} with output but no recorded spend render as gaps, not $0 — usage collection started later than the commit backfill.`,
				`${daily ? 'Windows' : 'Weeks'} with spend but no output render as gaps too. Usage is collected for every org, but commit and PR tracking start when an org opts in.`,
				gapSummary(rows, range.bucket),
			],
			preChart: summary ? h.p.class('mb-2 text-sm text-muted-foreground').children(summary) : null,
			children: InteractiveLineChart(h, {
				key: 'chart',
				props: {
					id: 'unit-cost-trend-chart',
					data: rows.map((row) => ({ ...row })),
					xDataKey: 'bucketStart',
					yDataKeys: ['value'],
					config,
					valueFormat: (value) => formatUsdRatio(value),
					showLegend: false,
					// Linear, with dots on the sparser weekly view: a spline over few observations invents waves between them.
					lineType: 'linear',
					showDots: !daily,
					className: CHART_SIZE,
				},
			}),
		})
	},
})
