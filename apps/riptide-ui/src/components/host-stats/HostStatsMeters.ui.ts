import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { TriangleAlert } from 'lucide'

import type { PressureLevel } from '@/lib/host-stats'

export const LEVEL_FILL: Record<PressureLevel, string> = {
	ok: 'bg-[var(--terminal-success)]',
	warn: 'bg-[var(--terminal-warning)]',
	crit: 'bg-[var(--terminal-error)]',
}

export const LEVEL_TEXT: Record<PressureLevel, string> = {
	ok: 'text-foreground',
	warn: 'text-[var(--terminal-warning)]',
	crit: 'text-[var(--terminal-error)]',
}

export const HostMeter = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly pct: number
		readonly level: PressureLevel
		readonly showLabel?: boolean | undefined
		readonly class?: string | undefined
	},
) => {
	const { label, pct, level, showLabel = true } = input
	return h.span
		.class(cn('inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground', input.class))
		.children(
			showLabel && h.span.class('uppercase tracking-wider text-[9px]').children(label),
			h.span
				.class('relative block h-1 w-11 bg-foreground/10')
				.children(
					h.span
						.class(cn('absolute inset-y-0 left-0 block', LEVEL_FILL[level]))
						.style({ width: `${Math.min(100, pct)}%` }),
				),
			h.span.class(cn('min-w-[28px] text-right tabular-nums', LEVEL_TEXT[level])).children(`${pct}%`),
		)
}

export const HostStatBar = <Msg, R = never>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly value: string
		readonly pct: number
		readonly level: PressureLevel
		readonly selfPct?: number | undefined
		readonly sub?: View.Input<Msg, R> | undefined
		readonly spark?: readonly number[] | undefined
		readonly sparkCriticalAt?: number | undefined
		readonly class?: string | undefined
	},
) => {
	const { label, value, pct, level, selfPct, sub, spark, sparkCriticalAt } = input
	return h.div.class(cn('font-mono text-[10px]', input.class)).children(
		h.div
			.class('flex items-baseline justify-between uppercase tracking-wider text-muted-foreground')
			.children(h.span.children(label), h.span.class(cn('tabular-nums', LEVEL_TEXT[level])).children(value)),
		h.div
			.class('relative mt-1 h-1.5 w-full bg-foreground/10')
			.children(
				h.span
					.class(cn('absolute inset-y-0 left-0 block', LEVEL_FILL[level]))
					.style({ width: `${Math.min(100, pct)}%` }),
				selfPct !== undefined &&
					h.span
						.class('absolute inset-y-0 left-0 block bg-[var(--terminal-accent)] opacity-90')
						.style({ width: `${Math.min(100, selfPct)}%` }),
			),
		spark !== undefined &&
			spark.length > 1 &&
			h.div.class('mt-1 flex h-3.5 items-end gap-px').children(
				spark.map((height, index) =>
					h.span
						.key(`${label}-${index}`)
						.class(
							cn(
								'flex-1',
								sparkCriticalAt !== undefined && height >= sparkCriticalAt
									? 'bg-[var(--terminal-error)]'
									: 'bg-foreground/30',
							),
						)
						.style({ height: `${Math.max(2, Math.min(100, height))}%` }),
				),
			),
		sub ? h.div.class('mt-0.5 text-[9px] text-muted-foreground').children(sub) : null,
	)
}

export const HostPressureNotice = <Msg, C extends View.Children<Msg> = []>(
	h: Html.H<Msg>,
	input: {
		readonly title: string
		readonly detail: string
		readonly actions?: C | undefined
		readonly level?: PressureLevel | undefined
	},
) => {
	const { title, detail, actions, level = 'warn' } = input
	return h.div
		.class(
			cn(
				'mt-2 flex items-start gap-2.5 border-l-2 px-3 py-2.5 text-xs',
				level === 'crit'
					? 'border-l-[var(--terminal-error)] bg-[var(--terminal-error)]/5'
					: 'border-l-[var(--terminal-warning)] bg-[var(--terminal-warning)]/5',
			),
		)
		.children(
			Icon(h, 'TriangleAlert', TriangleAlert, {
				class: cn(
					'mt-0.5 size-3.5 shrink-0',
					level === 'crit' ? 'text-[var(--terminal-error)]' : 'text-[var(--terminal-warning)]',
				),
			}),
			h.div
				.class('min-w-0')
				.children(
					h.div.class('text-foreground').children(title),
					h.div.class('mt-0.5 text-[11px] text-muted-foreground').children(detail),
					actions ? h.div.class('mt-1.5 flex gap-2').children(actions) : null,
				),
		)
}
