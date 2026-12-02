import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Skeleton } from '@humanlayer/ui/components/skeleton.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import {
	computeKpiTotals,
	formatUsdCompact,
	formatUsdPerLine,
	formatUsdRatio,
	LOW_VOLUME_LOC_FLOOR,
	spendCoverageSuspect,
} from './kpis'
import { LENS_DEFINITIONS, lensDenominatorLabel, lensRatio, type MetricLens } from './lenses'
import { type MetricsRange, formatRangeLength } from './range'
import { unitCostTrendStream } from './useUnitCostTrend.ui'
import { usersScatterStream } from './useUsersScatter.ui'

type ScatterData = RiptideApiOutputs['metrics']['usersScatter']
type TrendData = RiptideApiOutputs['metrics']['unitCostTrend']

const LensSchema = Schema.Literals(['commits', 'kloc', 'prs'])

export const MetricsKpiRowProps = Schema.Struct({
	class: Schema.optional(Schema.String),
	range: opaque<MetricsRange>(),
	// Lenses whose data pipeline is on (see availableLenses): one card each.
	lenses: Schema.Array(LensSchema),
	// The active lens: this card renders emphasized and drives the page.
	lens: LensSchema,
})

// `onLensChange(lens)`: a card was pressed.
export const MetricsKpiRowEvents = UiSchema.TaggedEnum({ RequestedChangeLens: { lens: LensSchema } })

const MetricsKpiRowMessage = UiSchema.TaggedEnum({
	ChangedScatter: { result: opaque<QueryObserverResult<ScatterData>>() },
	ChangedTrend: { result: opaque<QueryObserverResult<TrendData>>() },
	SelectedLens: { lens: LensSchema },
})

/** Grid classes per card count: Tailwind can't build class names at runtime. */
const gridColumns = (cardCount: number): string => {
	switch (cardCount) {
		case 1:
			return 'grid gap-6'
		case 2:
			return 'grid gap-6 sm:grid-cols-2'
		default:
			return 'grid gap-6 sm:grid-cols-3'
	}
}

/** Buckets below this and the halves are too small for the coverage comparison to mean anything. */
const MIN_COVERAGE_COMPARISON_BUCKETS = 4

// A KPI tile that is also a toggle button: aria-pressed marks the lens, Enter and Space select it.
const LensCard = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly label: string
		readonly value: string
		readonly unit: string | undefined
		readonly subline: string
		readonly warning: string | undefined
		readonly active: boolean
		readonly onSelect: Msg
	},
) =>
	Card(h, {
		class: cn(
			'cursor-pointer gap-1 p-4 text-left transition-colors',
			input.active ? 'border-primary/60 bg-primary/5' : 'hover:border-muted-foreground/40',
		),
	})
		.key(input.key)
		.attrs({ role: 'button', 'aria-pressed': String(input.active), tabindex: '0' })
		.on('click', input.onSelect)
		.on('keydown', ({ key }) => (key === 'Enter' || key === ' ' ? input.onSelect : undefined), {
			preventDefault: true,
		})
		.children(
			h.div.class('flex items-baseline justify-between gap-2').children(
				h.div.class('text-sm text-muted-foreground').children(input.label),
				// Layout reservation: transparent on inactive cards so the header height never shifts on lens change.
				h.div
					.attr('aria-hidden', 'true')
					.class(
						cn(
							'text-[10px] font-medium uppercase tracking-wide',
							input.active ? 'text-primary' : 'text-transparent',
						),
					)
					.children('lens'),
			),
			h.div
				.class(cn('text-3xl font-semibold', input.active && 'text-primary'))
				.children(
					input.value,
					input.unit
						? h.span.class('ml-1 text-base font-normal text-muted-foreground').children(input.unit)
						: undefined,
				),
			h.div.class('text-xs text-muted-foreground').children(input.subline),
			input.warning
				? h.div
						.class('flex items-center gap-1 text-xs text-amber-600 dark:text-amber-500')
						.children(Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-3 shrink-0' }), input.warning)
				: undefined,
		)

// The page's unit-cost cards, doubling as the lens selector. Everything derives from the usersScatter and unitCostTrend
// queries other cards already make. Shows nothing when the scatter query fails (its own card reports that).
// `MetricsKpiRow(h, { props: { range, lenses, lens, class? }, onEmit: { RequestedChangeLens: ({ lens }) => msg } })`.
export const MetricsKpiRow = Html.component({
	name: 'MetricsKpiRow',
	props: MetricsKpiRowProps,
	model: Schema.Struct({
		scatter: Schema.NullOr(opaque<QueryObserverResult<ScatterData>>()),
		trend: Schema.NullOr(opaque<QueryObserverResult<TrendData>>()),
	}),
	message: MetricsKpiRowMessage,
	events: MetricsKpiRowEvents,
}).make({
	init: () => ({ scatter: null, trend: null }),
	update: {
		ChangedScatter: ($, { result }) => $.evolve({ scatter: result }),
		ChangedTrend: ($, { result }) => $.evolve({ trend: result }),
		SelectedLens: ($, { lens }) => $.emit(MetricsKpiRowEvents.RequestedChangeLens({ lens })),
	},
	subscriptions: ({ props }) => {
		const key = [props.range.from, props.range.to, props.range.bucket]
		return [
			Subscription.make('MetricsKpiRow.scatter', key, () =>
				usersScatterStream(props.range).pipe(
					Stream.map((result) => MetricsKpiRowMessage.ChangedScatter({ result })),
				),
			),
			Subscription.make('MetricsKpiRow.trend', key, () =>
				unitCostTrendStream(props.range).pipe(
					Stream.map((result) => MetricsKpiRowMessage.ChangedTrend({ result })),
				),
			),
		]
	},
	view: (h, model) => {
		const { range, lenses, lens } = h.props
		const scatterData = model.scatter?.data
		const trendData = model.trend?.data
		const isLoading = model.scatter === null || model.scatter.isLoading
		const totals = scatterData ? computeKpiTotals(scatterData.data) : null

		// The coverage heuristic compares the full range against its most recent half; lead-in buckets sit outside the
		// range the cards describe, so they are excluded.
		const coverageSuspect = (() => {
			if (!trendData) {
				return false
			}
			const rows = trendData.data
				.filter((row) => row.inRange)
				.sort((a, b) => (a.bucketStart < b.bucketStart ? -1 : 1))
			if (rows.length < MIN_COVERAGE_COMPARISON_BUCKETS) {
				return false
			}
			const sum = (subset: typeof rows) => ({
				costUsd: subset.reduce((acc, row) => acc + row.costUsd, 0),
				locChanged: subset.reduce((acc, row) => acc + row.locChanged, 0),
			})
			const half = Math.floor(rows.length / 2)
			return spendCoverageSuspect(sum(rows), sum(rows.slice(-half)))
		})()

		// The scatter already renders a prominent error card (with Sentry capture) for this exact query.
		if (model.scatter?.error) {
			return h.text('')
		}

		if (isLoading || !totals) {
			return h.div.class(cn(gridColumns(lenses.length), h.props.class)).children(
				...lenses.map((key) =>
					Card(h, { class: 'gap-1 p-4' })
						.key(key)
						.children(
							Skeleton(h, { class: 'h-4 w-32' }),
							Skeleton(h, { class: 'mt-2 h-9 w-24' }),
							Skeleton(h, { class: 'mt-1 h-3 w-40' }),
						),
				),
			)
		}

		// Same floor as the tooltip: below it the org kLOC ratio is noise.
		const locLowVolume = totals.locChanged > 0 && totals.locChanged < LOW_VOLUME_LOC_FLOOR

		// A group of toggle buttons, NOT role="tablist": the tabs pattern promises keyboard navigation we don't implement.
		return h.div
			.class(cn(gridColumns(lenses.length), h.props.class))
			.attrs({ role: 'group', 'aria-label': 'Unit-cost lens' })
			.children(
				...lenses.map((key) => {
					const definition = LENS_DEFINITIONS[key]
					const ratio = lensRatio(totals, key)
					const lowVolume = key === 'kloc' && locLowVolume
					const value = ratio === null || lowVolume ? '—' : formatUsdRatio(ratio)
					let subline: string
					if (ratio === null) {
						subline = key === 'prs' ? 'no PRs merged in range' : 'no tracked commits in range'
					} else if (lowVolume) {
						subline = `low volume — under ${LOW_VOLUME_LOC_FLOOR.toLocaleString()} lines changed in range`
					} else {
						subline = `${formatUsdCompact(totals.costUsd)} ÷ ${lensDenominatorLabel(totals, key)}${
							key === 'kloc' ? ` · ≈ ${formatUsdPerLine(ratio)} per line` : ''
						}`
					}
					return LensCard(h, {
						key,
						label: definition.kpiLabel,
						value,
						unit: ratio !== null && !lowVolume ? definition.unit : undefined,
						subline,
						active: key === lens,
						onSelect: MetricsKpiRowMessage.SelectedLens({ lens: key satisfies MetricLens }),
						warning:
							ratio !== null && !lowVolume && coverageSuspect
								? `spend history may not cover this full ${formatRangeLength(range)}`
								: undefined,
					})
				}),
			)
	},
})
