import type { Html } from '@effect/ui/html'
import { Tooltip, TooltipContent, TooltipRowTrigger } from '@humanlayer/ui/components/tooltip.ui'

import { bucketNoun } from './clientBuckets'
import { formatUsdExact } from './kpis'
import type { MetricsRange } from './range'
import { MAX_BODY_HEIGHT, SHARE_CELL, SPARK_CELL, SPARK_HEIGHT, SPARK_WIDTH } from './RankedSpendChart'
import { activeBucketsLabel, formatShare, type SpendRanking, sparklineGeometry } from './spendRanking'

const TooltipRow = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly value: string }) =>
	h.div
		.class('flex justify-between gap-6')
		.children(
			h.span.class('text-muted-foreground').children(input.label),
			h.span.class('tabular-nums').children(input.value),
		)

const Sparkline = <Msg>(
	h: Html.H<Msg>,
	input: { readonly values: ReadonlyArray<number>; readonly peakIndex: number; readonly color: string },
) => {
	const { color } = input
	const geometry = sparklineGeometry([...input.values], input.peakIndex, SPARK_WIDTH, SPARK_HEIGHT)
	const box = { width: String(SPARK_WIDTH), height: String(SPARK_HEIGHT), role: 'presentation' }

	// No honest curve to draw (one bucket, or a window of rounding dust): a flat baseline says "present but negligible".
	if (!geometry) {
		return h.svg
			.attrs(box)
			.class('block')
			.children(
				h.line.attrs({
					x1: '2',
					x2: String(SPARK_WIDTH - 2),
					y1: String(SPARK_HEIGHT - 2),
					y2: String(SPARK_HEIGHT - 2),
					stroke: color,
					'stroke-width': '1.2',
					opacity: '0.5',
				}),
			)
	}

	return h.svg
		.attrs(box)
		.class('block')
		.children(
			h.path.attrs({ d: geometry.area, fill: color, opacity: '0.16' }),
			h.path.attrs({ d: geometry.line, fill: 'none', stroke: color, 'stroke-width': '1.2', opacity: '0.9' }),
			h.circle.attrs({ cx: String(geometry.peakX), cy: String(geometry.peakY), r: '2.2', fill: color }),
		)
}

// Ranked spend rows: one row per series, ordered by window total, each with a proportional bar, its dollars, its share and a
// sparkline with the peak bucket marked. Each row is a tooltip trigger (a tab stop) whose popup is the row's last child.
// `RankedSpendChart(h, { ranking, bucket, labelHeader })`.
export const RankedSpendChart = <Msg>(
	h: Html.H<Msg>,
	input: { readonly ranking: SpendRanking; readonly bucket: MetricsRange['bucket']; readonly labelHeader: string },
) => {
	const { ranking, bucket, labelHeader } = input
	const activeLabel = activeBucketsLabel(bucket)

	return h.div.class(`${MAX_BODY_HEIGHT} overflow-y-auto`).children(
		h.table.class('w-full text-xs').children(
			h.thead.children(
				h.tr
					.class('border-border border-b text-[10px] text-muted-foreground uppercase tracking-wide')
					.children(
						h.th.class('w-2 pb-1.5 pr-1.5').attr('aria-label', 'Colour'),
						h.th.class('pb-1.5 pr-2 text-left font-normal').children(labelHeader),
						h.th.class('w-full pb-1.5 pr-2').attr('aria-label', 'Relative spend'),
						h.th.class('whitespace-nowrap pb-1.5 pr-2 text-right font-normal').children('Spend'),
						h.th
							.class(`${SHARE_CELL} whitespace-nowrap pb-1.5 pr-2 text-right font-normal`)
							.children('Share'),
						h.th.class(`${SPARK_CELL} pb-1.5 text-left font-normal`).children('Trend'),
					),
			),
			h.tbody.children(
				...ranking.rows.map((row) => {
					const peakBucket = ranking.buckets[row.peakIndex]
					return Tooltip(h, {
						key: row.key,
						props: { side: 'top' },
						view: (tooltip) =>
							TooltipRowTrigger(
								tooltip,
								h.tr
									.attr('tabindex', '0')
									.class(
										'border-border/40 border-b last:border-0 hover:bg-accent/40 focus-visible:bg-accent/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset',
									),
							).children(
								h.td
									.class('py-0.5 pr-1.5')
									.children(h.span.class('block size-2').style({ backgroundColor: row.color })),
								h.td.class('whitespace-nowrap py-0.5 pr-2').children(row.label),
								h.td.class('py-0.5 pr-2').children(
									h.span.class('block h-2.5 bg-muted').children(
										h.span.class('block h-full').style({
											// max(): a row exists because it has spend, so it must draw something.
											width: `max(1px, ${(row.barFraction * 100).toFixed(1)}%)`,
											backgroundColor: row.color,
										}),
									),
								),
								h.td
									.class('whitespace-nowrap py-0.5 pr-2 text-right tabular-nums')
									.children(formatUsdExact(row.total)),
								h.td
									.class(
										`${SHARE_CELL} whitespace-nowrap py-0.5 pr-2 text-right text-muted-foreground tabular-nums`,
									)
									.children(formatShare(row.share)),
								h.td.class(`${SPARK_CELL} py-0.5`).children(
									Sparkline(h, {
										values: row.values,
										peakIndex: row.peakIndex,
										color: row.color,
									}),
								),
								TooltipContent(h, tooltip, {
									class: 'border border-border/50 bg-background text-foreground shadow-xl',
									arrowClass: 'bg-background fill-background',
									children: [
										h.div.class('grid gap-1').children(
											h.div.class('font-medium').children(row.label),
											TooltipRow(h, { label: 'Spend', value: formatUsdExact(row.total) }),
											TooltipRow(h, { label: 'Share', value: formatShare(row.share) }),
											peakBucket
												? TooltipRow(h, {
														label: bucket === 'week' ? 'Peak week' : 'Peak day',
														value: `${bucketNoun(peakBucket, bucket)} · ${formatUsdExact(row.peak)}`,
													})
												: undefined,
											TooltipRow(h, {
												label: activeLabel,
												value: `${row.activeBuckets} / ${ranking.buckets.length}`,
											}),
										),
									],
								}),
							),
					})
				}),
			),
		),
	)
}
