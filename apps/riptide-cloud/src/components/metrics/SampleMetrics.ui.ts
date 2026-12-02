import type { Html } from '@effect/ui/html'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'

const SampleKpi = <Msg>(
	h: Html.H<Msg>,
	input: { readonly label: string; readonly value: string; readonly detail: string; readonly highlighted?: boolean },
) =>
	h.div
		.class(`flex flex-col gap-1 rounded-lg border p-4 ${input.highlighted ? 'border-primary' : ''}`)
		.children(
			h.span.class('text-muted-foreground text-xs uppercase tracking-wide').children(input.label),
			h.span.class('font-semibold text-3xl tabular-nums').children(input.value),
			h.span.class('text-muted-foreground text-xs tabular-nums').children(input.detail),
		)

const SampleBar = <Msg>(
	h: Html.H<Msg>,
	input: { readonly name: string; readonly width: string; readonly value: string },
) =>
	h.div
		.class('grid grid-cols-[8rem_1fr_3rem] items-center gap-3')
		.children(
			h.span.class('truncate text-muted-foreground text-xs').children(input.name),
			h.span
				.class('h-3.5 bg-muted')
				.children(h.span.class('block h-full bg-primary').style({ width: input.width })),
			h.span.class('text-right text-xs tabular-nums').children(input.value),
		)

const gridLine = <Msg>(h: Html.H<Msg>, x1: number, x2: number, y: number) =>
	h.line.attrs({ x1: String(x1), y1: String(y), x2: String(x2), y2: String(y) })

const dot = <Msg>(h: Html.H<Msg>, cx: number, cy: number, r: number) =>
	h.circle.attrs({ cx: String(cx), cy: String(cy), r: String(r) })

const axisLabel = <Msg>(h: Html.H<Msg>, x: number, y: number, label: string) =>
	h.svgText.attrs({ x: String(x), y: String(y) }).children(label)

// Hand-set drawings, not the real cards fed fake rows: `EfficiencySample(h)` and `AdoptionSample(h)`.
export const EfficiencySample = <Msg>(h: Html.H<Msg>) =>
	h.div.class('flex flex-col gap-6').children(
		h.div
			.class('grid grid-cols-1 gap-6 sm:grid-cols-3')
			.children(
				SampleKpi(h, { label: 'Cost per commit', value: '$3.84', detail: '1,284 commits', highlighted: true }),
				SampleKpi(h, { label: 'Cost per 1k lines', value: '$1.19', detail: '4.1M lines changed' }),
				SampleKpi(h, { label: 'Cost per merged PR', value: '$27.60', detail: '178 merged' }),
			),
		h.div.class('grid grid-cols-1 gap-6 lg:grid-cols-5').children(
			Card(h, { class: 'lg:col-span-3' }).children(
				CardHeader(h).children(
					CardTitle(h).children('Spend vs commits, by person'),
					CardDescription(h).children('Every member with a session in range'),
				),
				CardContent(h).children(
					h.svg
						.attrs({ viewBox: '0 0 420 190', role: 'presentation' })
						.class('h-[220px] w-full')
						.children(
							h.g
								.class('stroke-border')
								.attr('stroke-width', '1')
								.children(
									gridLine(h, 44, 410, 16),
									gridLine(h, 44, 410, 58),
									gridLine(h, 44, 410, 100),
									gridLine(h, 44, 410, 142),
								),
							h.g
								.class('fill-primary')
								.children(
									dot(h, 78, 146, 5),
									dot(h, 104, 132, 5),
									dot(h, 131, 138, 5),
									dot(h, 158, 118, 6),
									dot(h, 176, 126, 5),
									dot(h, 199, 104, 6),
									dot(h, 221, 112, 5),
									dot(h, 246, 88, 7),
									dot(h, 268, 96, 5),
									dot(h, 291, 74, 6),
									dot(h, 314, 82, 5),
									dot(h, 337, 60, 7),
									dot(h, 362, 68, 5),
									dot(h, 386, 44, 6),
									dot(h, 352, 128, 7),
									dot(h, 128, 42, 7),
								),
							h.g
								.class('fill-muted-foreground')
								.attr('font-size', '9')
								.children(
									axisLabel(h, 8, 20, '$4k'),
									axisLabel(h, 8, 104, '$2k'),
									axisLabel(h, 8, 164, '$0'),
									axisLabel(h, 44, 180, '0'),
									axisLabel(h, 352, 180, '240 commits'),
								),
						),
				),
			),
			Card(h, { class: 'lg:col-span-2' }).children(
				CardHeader(h).children(
					CardTitle(h).children('Cost per commit over time'),
					CardDescription(h).children('7-day trailing'),
				),
				CardContent(h).children(
					h.svg
						.attrs({ viewBox: '0 0 280 190', role: 'presentation' })
						.class('h-[220px] w-full')
						.children(
							h.g
								.class('stroke-border')
								.attr('stroke-width', '1')
								.children(
									gridLine(h, 40, 272, 24),
									gridLine(h, 40, 272, 68),
									gridLine(h, 40, 272, 112),
									gridLine(h, 40, 272, 156),
								),
							h.polyline
								.attrs({
									points: '56,52 100,74 144,66 188,96 232,110 266,104',
									fill: 'none',
									'stroke-width': '2',
									'stroke-linecap': 'round',
									'stroke-linejoin': 'round',
								})
								.class('stroke-primary'),
							dot(h, 266, 104, 4).class('fill-primary'),
							h.g
								.class('fill-muted-foreground')
								.attr('font-size', '9')
								.children(axisLabel(h, 8, 28, '$6'), axisLabel(h, 8, 116, '$2')),
						),
				),
			),
		),
	)

export const AdoptionSample = <Msg>(h: Html.H<Msg>) =>
	Card(h).children(
		CardHeader(h).children(
			CardTitle(h).children('Agent commits by repository'),
			CardDescription(h).children('1,284 commits across 11 repositories'),
		),
		CardContent(h).children(
			h.div
				.class('flex flex-col gap-3')
				.children(
					SampleBar(h, { name: 'riptide-ui', width: '100%', value: '412' }),
					SampleBar(h, { name: 'riptide-api', width: '71%', value: '293' }),
					SampleBar(h, { name: 'riptide-daemon', width: '48%', value: '198' }),
					SampleBar(h, { name: 'packages/ui', width: '31%', value: '127' }),
					SampleBar(h, { name: 'pulumi-infra', width: '17%', value: '71' }),
				),
		),
	)
