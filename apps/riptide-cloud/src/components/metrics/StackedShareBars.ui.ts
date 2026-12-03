import type { Html } from '@effect/ui/html'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'

import { formatUsdExact } from './kpis'
import { type CrossTab, type CrossTabRow, drawableSegments, formatSegmentShare } from './userCrossTab'

/**
 * The 300px the ranked cards use, so the two rows of the Workflow tab line up.
 * Rows are ~34px, so eight people fit before it scrolls.
 */
export const MAX_BODY_HEIGHT = 'max-h-[300px]'

export interface StackedShareBarsProps {
	crossTab: CrossTab
	/** Names the buckets in the legend and the tooltip — 'stage' or 'mode'. */
	bucketNoun: string
}

const TooltipRow = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly value: string }) =>
	h.div
		.class('flex justify-between gap-6')
		.children(
			h.span.class('text-muted-foreground').children(input.label),
			h.span.class('tabular-nums').children(input.value),
		)

const PersonBar = <Msg>(h: Html.H<Msg>, input: { readonly row: CrossTabRow; readonly bucketNoun: string }) => {
	const { row, bucketNoun } = input
	const drawn = drawableSegments(row)
	// True share, before drawableSegments re-bases the drawn widths.
	const shareOf = (key: string) => row.segments.find((entry) => entry.key === key)?.share ?? 0

	return h.div
		.class('flex flex-col gap-1')
		.key(row.userId)
		.children(
			h.div
				.class('flex items-baseline justify-between gap-3 text-xs')
				.children(
					h.span.class('truncate').children(row.label),
					h.span.class('shrink-0 tabular-nums text-muted-foreground').children(formatUsdExact(row.total)),
				),
			h.div.class('flex h-3 w-full overflow-hidden bg-muted').children(
				...drawn.map((segment) =>
					Tooltip(h, {
						key: segment.key,
						props: { side: 'top' },
						view: (tooltip) =>
							TooltipSpanTrigger(
								tooltip,
								h.span
									.attrs({
										tabindex: '0',
										'aria-label': `${row.label}, ${segment.label}, ${formatUsdExact(segment.total)}, ${formatSegmentShare(shareOf(segment.key))} of their spend`,
									})
									.class(
										'block h-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset',
									)
									.style({
										width: `${(segment.share * 100).toFixed(3)}%`,
										backgroundColor: segment.color,
									}),
							).children(
								TooltipContent(h, tooltip, {
									class: 'border border-border/50 bg-background text-foreground shadow-xl',
									arrowClass: 'bg-background fill-background',
									children: [
										h.div.class('grid gap-1').children(
											h.div.class('font-medium').children(row.label),
											TooltipRow(h, { label: bucketNoun, value: segment.label }),
											TooltipRow(h, { label: 'Spend', value: formatUsdExact(segment.total) }),
											TooltipRow(h, {
												label: 'Of their spend',
												value: formatSegmentShare(shareOf(segment.key)),
											}),
										),
									],
								}),
							),
					}),
				),
			),
		)
}

// One 100% stacked bar per person, segmented by that person's own mix, and a legend: `StackedShareBars(h, { crossTab, bucketNoun })`.
export const StackedShareBars = <Msg>(h: Html.H<Msg>, input: StackedShareBarsProps) =>
	h.div.class('flex flex-col gap-3').children(
		h.div
			.class(`${MAX_BODY_HEIGHT} flex flex-col gap-2.5 overflow-y-auto`)
			.children(...input.crossTab.rows.map((row) => PersonBar(h, { row, bucketNoun: input.bucketNoun }))),
		h.div
			.class('flex flex-wrap gap-x-3 gap-y-1 border-border/40 border-t pt-2 text-[10px] text-muted-foreground')
			.children(
				...input.crossTab.series.map((entry) =>
					h.span
						.class('inline-flex items-center gap-1.5')
						.key(entry.key)
						.children(
							h.span.class('block size-2 shrink-0').style({ backgroundColor: entry.color }),
							entry.label,
						),
				),
			),
	)
