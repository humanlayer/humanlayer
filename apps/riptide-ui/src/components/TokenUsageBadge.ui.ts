import { Html } from '@effect/ui/html'
import {
	getContextWindowUsagePercentage,
	resolveEffectiveContextWindow,
} from '@humanlayer/schemas/effect/model-context'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { CircleAlert } from 'lucide'

// Threshold percentages for visual warnings
const TOKEN_USAGE_THRESHOLDS = {
	WARNING: 60, // Show warning color at 60%
	CRITICAL: 90, // Show error color at 90%
}

// 999,500+ rounds to "1M"+; keeps sub-million counts in "k" so we never emit "1000k".
function formatCondensedTokenCount(count: number): string {
	if (count >= 999_500) {
		const millions = count / 1_000_000
		return `${millions >= 10 ? Math.round(millions) : Math.round(millions * 10) / 10}M`
	}
	if (count >= 1000) return `${Math.round(count / 1000)}k`
	return `${count}`
}

// Color by threshold: destructive at the critical mark, warning text from the warning mark, success text below.
function toneOf(percentage: number): { variant: 'secondary' | 'destructive'; textColorClass: string } {
	if (percentage >= TOKEN_USAGE_THRESHOLDS.CRITICAL) {
		return { variant: 'destructive', textColorClass: '' }
	}
	if (percentage >= TOKEN_USAGE_THRESHOLDS.WARNING) {
		return { variant: 'secondary', textColorClass: 'text-[var(--terminal-warning)]' }
	}
	return { variant: 'secondary', textColorClass: 'text-[var(--terminal-success)]' }
}

export const TokenUsageBadgeProps = Schema.Struct({
	contextWindowTokens: Schema.optional(Schema.NullOr(Schema.Number)),
	contextWindowLimit: Schema.optional(Schema.NullOr(Schema.Number)),
	provider: Schema.optional(Schema.NullOr(Schema.String)),
	model: Schema.optional(Schema.NullOr(Schema.String)),
	/** Show rounded counts without the percentage (`45k/168k`), used on mobile where the pill row can't fit the full comma-separated numbers. */
	condensed: Schema.optional(Schema.Boolean),
	className: Schema.optional(Schema.String),
})

export const TokenUsageBadge = Html.component({
	name: 'TokenUsageBadge',
	props: TokenUsageBadgeProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { contextWindowTokens, contextWindowLimit, provider, model, condensed = false, className } = h.props
		// Don't show if no token data (but allow 0 as a valid value)
		if (contextWindowTokens === undefined || contextWindowTokens === null) {
			return h.text('')
		}

		const limit = resolveEffectiveContextWindow({ provider, model, runtimeContextWindow: contextWindowLimit })
		const percentage = getContextWindowUsagePercentage(provider, contextWindowTokens, limit)
		const { variant, textColorClass } = toneOf(percentage)

		const formattedTokens = contextWindowTokens.toLocaleString()
		const formattedLimit = limit.toLocaleString()

		const badge = Badge(h, {
			variant,
			class: cn('font-mono text-xs gap-1', textColorClass, className),
		})

		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipSpanTrigger(tooltip, badge).children(
					percentage >= TOKEN_USAGE_THRESHOLDS.CRITICAL &&
						Icon(h, 'CircleAlert', CircleAlert, { class: 'h-3 w-3' }),
					h.span.children(
						condensed
							? `${formatCondensedTokenCount(contextWindowTokens)}/${formatCondensedTokenCount(limit)}`
							: `${formattedTokens}/${formattedLimit} (${percentage}%)`,
					),
					TooltipContent(h, tooltip, {
						children: [
							h.div
								.class('font-mono text-xs')
								.children(
									h.div.children(`Context Usage: ${percentage}%`),
									h.div.children(`Tokens Used: ${formattedTokens}`),
									h.div.children(`Context Limit: ${formattedLimit}`),
									percentage >= TOKEN_USAGE_THRESHOLDS.WARNING &&
										h.div
											.class('mt-1 text-[var(--terminal-warning)]')
											.children('Warning: Approaching context limit'),
								),
						],
					}),
				),
		})
	},
})
