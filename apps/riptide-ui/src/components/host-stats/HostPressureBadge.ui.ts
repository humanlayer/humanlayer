import { Html } from '@effect/ui/html'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { TriangleAlert } from 'lucide'

import { formatGb, formatSessionCount, type HostPressure, type PressureLevel } from '@/lib/host-stats'

const BADGE_LEVEL_CLASS: Record<PressureLevel, string> = {
	crit: 'border-[var(--terminal-error)]/40 bg-[var(--terminal-error)]/10 text-[var(--terminal-error)]',
	warn: 'border-[var(--terminal-warning)]/40 bg-[var(--terminal-warning)]/10 text-[var(--terminal-warning)]',
	ok: 'border-border text-muted-foreground',
}

export const HostPressureBadgeProps = Schema.Struct({
	hostName: Schema.String,
	pressure: opaque<HostPressure>(),
	open: Schema.optional(Schema.Boolean),
})

// `HostPressureBadge(h, { props: { hostName, pressure, open } })`. The tooltip is a headless owner: give the badge a `key` when a view draws two.
export const HostPressureBadge = Html.component({
	name: 'HostPressureBadge',
	props: HostPressureBadgeProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { hostName, pressure, open } = h.props
		const { memLevel, memPct, cpuPct } = pressure
		const cpuLoad = pressure.load1 === undefined ? '' : ` · load ${pressure.load1.toFixed(1)}`

		return Tooltip(h, {
			props: { open, side: 'bottom', align: 'end' },
			view: (tooltip) =>
				TooltipSpanTrigger(
					tooltip,
					h.span.class(
						cn(
							'inline-flex shrink-0 items-center gap-1 border px-1.5 py-px font-mono text-[10px] uppercase tracking-wider',
							BADGE_LEVEL_CLASS[memLevel],
						),
					),
				).children(
					memLevel !== 'ok' && Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-3' }),
					memLevel === 'ok' ? `cpu ${cpuPct}% · mem ${memPct}%` : `mem ${memPct}%`,
					TooltipContent(h, tooltip, {
						class: 'w-64 font-mono text-[11px]',
						children: [
							h.div
								.class('flex justify-between gap-6')
								.children(
									h.span.children(hostName),
									h.span
										.class('text-muted-foreground')
										.children(formatSessionCount(pressure.sessionCount)),
								),
							h.div.class('my-1.5 border-t border-border'),
							h.div
								.class('flex justify-between gap-6')
								.children(
									h.span.class('text-muted-foreground').children('memory'),
									h.span
										.class(memLevel === 'ok' ? '' : 'text-[var(--terminal-error)]')
										.children(
											formatGb(pressure.memUsedBytes),
											' / ',
											formatGb(pressure.memTotalBytes),
										),
								),
							h.div
								.class('flex justify-between gap-6')
								.children(
									h.span.class('text-muted-foreground').children('cpu'),
									h.span
										.class(pressure.cpuLevel === 'ok' ? '' : 'text-[var(--terminal-warning)]')
										.children(`${cpuPct}%${cpuLoad}`),
								),
							pressure.memDaemonTreeBytes !== undefined &&
								h.div
									.class('flex justify-between gap-6')
									.children(
										h.span.class('text-muted-foreground').children('agent sessions'),
										h.span.children(formatGb(pressure.memDaemonTreeBytes)),
									),
						],
					}),
				),
		})
	},
})
