import type { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	type UsageLimitSeverity,
	type UsageLimitWindow,
	usageWindowHasReset,
	usageWindowLabel,
	usageWindowSeverity,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { cn } from '@humanlayer/ui/lib/utils'

import {
	orderedUsageWindows,
	severityFillClass,
	severityTextClass,
	USAGE_LIMITS_UNSUPPORTED_COPY,
} from './usage-limit-presentation'
import { describeWindow, shortLabel } from './UsageLimitBars'

export const UsageLimitBar = <Msg>(
	h: Html.H<Msg>,
	input: { readonly usedPercent: number; readonly severity: UsageLimitSeverity; readonly class?: string | undefined },
) =>
	h.div
		.attrs({
			role: 'progressbar',
			'aria-valuemin': '0',
			'aria-valuemax': '100',
			'aria-valuenow': String(Math.min(100, Math.round(input.usedPercent))),
		})
		.class(cn('relative h-1.5 w-full overflow-hidden bg-[var(--terminal-border)]/40', input.class))
		.children(
			h.div
				.class(cn('absolute inset-y-0 left-0', severityFillClass[input.severity]))
				.style({ width: `${Math.min(100, input.usedPercent)}%` }),
		)

const UsageLimitRow = <Msg>(h: Html.H<Msg>, id: string, window: UsageLimitWindow, small: boolean) => {
	const severity = usageWindowSeverity(window)
	const { percent, detail } = describeWindow(window)
	return h.div
		.key(id)
		.class(
			cn(
				'grid items-center',
				small ? 'grid-cols-[2.5rem_1fr_2rem] gap-1.5' : 'grid-cols-[7.5rem_1fr_2.75rem_9.5rem] gap-3',
			),
		)
		.children(
			h.span.class('truncate text-muted-foreground').children(small ? shortLabel(id) : usageWindowLabel(id)),
			UsageLimitBar(h, {
				usedPercent: usageWindowHasReset(window) ? 0 : window.used_percent,
				severity,
				class: small ? 'h-1' : undefined,
			}),
			h.span.class(cn('text-right tabular-nums', severityTextClass[severity])).children(percent),
			!small && h.span.class('truncate text-muted-foreground').children(detail),
		)
}

// `UsageLimitBars(h, { limits, size, class })` is the unsupported note, the rows, or `undefined` when there is nothing to show.
export const UsageLimitBars = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly limits: ClaudeUsageLimits | null | undefined
		readonly size?: 'md' | 'sm' | undefined
		readonly class?: string | undefined
	},
) => {
	const { limits, size = 'md' } = input
	if (!limits) {
		return undefined
	}
	if (!limits.available) {
		return h.p
			.class(cn('font-mono text-[11px] text-muted-foreground', input.class))
			.children(USAGE_LIMITS_UNSUPPORTED_COPY)
	}
	const windows = orderedUsageWindows(limits)
	if (windows.length === 0) {
		return undefined
	}
	const small = size === 'sm'
	return h.div
		.class(cn('grid font-mono', small ? 'gap-1 text-[9px]' : 'gap-1.5 text-[11px]', input.class))
		.children(windows.map(([id, window]) => UsageLimitRow(h, id, window, small)))
}
