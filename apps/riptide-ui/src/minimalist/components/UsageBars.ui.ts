import type { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageWindowHasReset,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'

import { formatUsagePercent, formatUsageReset } from '@/components/usage-limits/format-usage-reset'
import { orderedUsageWindows, USAGE_LIMITS_UNSUPPORTED_COPY } from '@/components/usage-limits/usage-limit-presentation'

// A host's Claude usage windows as thin grey bars; amber past 80%.
export const UsageBars = <Msg>(h: Html.H<Msg>, input: { readonly limits: ClaudeUsageLimits | null | undefined }) => {
	const { limits } = input
	if (!limits) {
		return h.div.class('note').children("No usage reported yet. It shows after the host's next session.")
	}
	if (!limits.available) {
		return h.div.class('note').children(USAGE_LIMITS_UNSUPPORTED_COPY)
	}
	return h.div.class('usage').children(
		...orderedUsageWindows(limits).map(([id, window]) => {
			const used = usageWindowHasReset(window) ? 0 : window.used_percent
			const reset = formatUsageReset(window.resets_at)
			return h.div
				.key(id)
				.class('usage-row')
				.attr('title', reset ? `Resets ${reset}` : undefined)
				.children(
					h.span.class('l').children(usageWindowLabel(id)),
					h.span
						.class(used >= 80 ? 'meter high' : 'meter')
						.children(h.i.style({ width: `${Math.min(100, used)}%` })),
					h.span.class('p').children(usageWindowHasReset(window) ? 'reset' : formatUsagePercent(used)),
				)
		}),
	)
}

/** The tightest window in a few words, for pickers: "5-hour 42% used". */
export function usageSummary(limits: ClaudeUsageLimits | null | undefined): string | null {
	const worst = mostConstrainedUsageWindow(limits)
	if (!worst || usageWindowHasReset(worst.window)) return null
	return `${usageWindowLabel(worst.id)} ${formatUsagePercent(worst.window.used_percent)} used`
}
