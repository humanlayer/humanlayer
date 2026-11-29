import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TokenUsageBadge as TokenUsageBadgeUi } from './TokenUsageBadge.ui'

interface TokenUsageBadgeProps {
	contextWindowTokens?: number | null
	contextWindowLimit?: number | null
	provider?: string | null
	model?: string | null
	/** Show rounded counts without the percentage (`45k/168k`) — used on mobile
	 * where the pill row can't fit the full comma-separated numbers. */
	condensed?: boolean
	className?: string
}

export function TokenUsageBadge({
	contextWindowTokens,
	contextWindowLimit,
	provider,
	model,
	condensed = false,
	className,
}: TokenUsageBadgeProps) {
	return (
		<Island
			component={TokenUsageBadgeUi}
			props={{ contextWindowTokens, contextWindowLimit, provider, model, condensed, className }}
		/>
	)
}
