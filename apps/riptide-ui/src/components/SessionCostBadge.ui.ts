import { Html } from '@effect/ui/html'
import type { SessionModelUsage } from '@humanlayer/schemas/effect/model-usage'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'

import { type NormalizedTokenUsage, normalizeSessionModelUsage, parseSessionModelUsage } from './session-model-usage'

export const SESSION_COST_BADGE_ACCESSIBLE_NAME = 'Session cost and token usage'

/**
 * Formats a cost value as USD with 3 decimal places
 * e.g., 0.05 -> "$0.050", 1.234 -> "$1.234"
 */
function formatCost(cost: number): string {
	return `$${cost.toFixed(3)}`
}

/**
 * Formats token count with thousands separators
 */
function formatTokens(tokens: number | undefined | null): string {
	if (tokens === undefined || tokens === null) return '0'
	return tokens.toLocaleString()
}

const UsageBreakdown = <Msg>(h: Html.H<Msg>, usage: NormalizedTokenUsage) =>
	h.div
		.class('pl-2')
		.children(
			h.div.children(`Total Tokens: ${formatTokens(usage.totalTokens)}`),
			h.div.children(`Total Input: ${formatTokens(usage.totalInput)}`),
			h.div.children(`Uncached Input: ${formatTokens(usage.uncachedInput)}`),
			h.div.children(`Cache Read: ${formatTokens(usage.cacheRead)}`),
			h.div.children(`Cache Write: ${formatTokens(usage.cacheWrite)}`),
			h.div.children(`Output: ${formatTokens(usage.output)}`),
		)

export const SessionCostBadgeProps = Schema.Struct({
	totalCostUsd: Schema.optional(Schema.NullOr(Schema.Number)),
	modelUsage: Schema.optional(opaque<SessionModelUsage | string | null>()),
	className: Schema.optional(Schema.String),
})

export const SessionCostBadge = Html.component({
	name: 'SessionCostBadge',
	props: SessionCostBadgeProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { totalCostUsd, modelUsage: rawModelUsage, className } = h.props
		// Don't show if no cost data
		if (totalCostUsd === undefined || totalCostUsd === null) {
			return h.text('')
		}

		// Parse modelUsage - may come as string from Electric sync
		const modelUsage = parseSessionModelUsage(rawModelUsage)
		const hasModelUsage = modelUsage && Object.keys(modelUsage).length > 0
		const normalizedUsage = hasModelUsage ? normalizeSessionModelUsage(modelUsage) : null

		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Badge(h, {
						element: h.button.attrs({ type: 'button', 'aria-label': SESSION_COST_BADGE_ACCESSIBLE_NAME }),
						variant: 'secondary',
						class: cn('font-mono text-xs', className),
					}),
				).children(
					formatCost(totalCostUsd),
					TooltipContent(h, tooltip, {
						children: [
							h.div
								.class('font-mono text-xs')
								.children(
									h.div.children(`Session Cost: ${formatCost(totalCostUsd)}`),
									normalizedUsage &&
										h.div
											.class('mt-1')
											.children(
												h.div.children('Session Total'),
												UsageBreakdown(h, normalizedUsage.totals),
											),
									normalizedUsage &&
										Object.entries(normalizedUsage.byModel).map(([model, usage]) =>
											h.div
												.key(model)
												.class('mt-1')
												.children(h.div.children(model), UsageBreakdown(h, usage)),
										),
								),
						],
					}),
				),
		})
	},
})
