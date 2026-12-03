import type { Html } from '@effect/ui/html'
import { Tooltip, TooltipContent, TooltipRowTrigger } from '@humanlayer/ui/components/tooltip.ui'

import { bucketNoun } from './clientBuckets'
import { formatUsdExact } from './kpis'
import type { MetricsRange } from './range'
import { activeBucketsLabel, formatShare, type SpendRanking, sparklineGeometry } from './spendRanking'

/**
 * Sparkline box. 72px, not the 104 the first cut used: `CardContent` adds
 * `px-6` on top of the card's `p-4`, so a half-width card at a 1280px viewport
 * holds ~396px of content, and a 104px trend column left the bar nothing.
 */
export const SPARK_WIDTH = 72
export const SPARK_HEIGHT = 16

/**
 * The 300px the grouped-bar chart used to occupy. Rows are ~19px, so 11 stages
 * fit with room to spare; this is a ceiling, not a floor — a card with four
 * modes does not pad itself out to 300px of whitespace, and a vocabulary longer
 * than the box scrolls instead of shrinking its rows.
 */
export const MAX_BODY_HEIGHT = 'max-h-[300px]'

/**
 * An AUTO-layout table, and the auto is load-bearing.
 *
 * The first cut used `table-fixed` with pixel column widths summing to 382px.
 * Below ~400px of card content the bar column — the whole point of a ranking —
 * collapsed to 0px and the card grew a sideways scrollbar (measured: a 188px
 * container held a 394px table and a 0px bar). Replacing it with a CSS grid
 * then let the label shrink instead, which turned 'research' and
 * 'research-questions' into the same "resear…" and 'design-prd' and
 * 'design-tdd' into the same "design…" — two pairs of rows a reader cannot tell
 * apart. A per-row grid also sizes its own columns, so every bar started at a
 * different x and bar lengths stopped being comparable.
 *
 * Auto table layout gets all three right for free: columns are shared across
 * rows, so bars share a baseline; the label column sizes to its longest label,
 * so no name is ever cut; and the bar cell carries `w-full`, the classic way to
 * make one cell absorb whatever is left.
 *
 * Two columns of numbers plus a trend need roughly 320px, so the cards only go
 * side by side at `xl` (see advanced-metrics.tsx) and below `sm` — a phone —
 * the trend and the share drop out, leaving the label, the bar and the dollars.
 */
export const SPARK_CELL = 'hidden sm:table-cell'

/** Share is the first number to go: below `sm` the bar and the dollars carry it. */
export const SHARE_CELL = 'hidden sm:table-cell'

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
