import { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Badge } from '@humanlayer/ui/components/badge'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip'
import { cn } from '@humanlayer/ui/lib/utils'
import { Icon } from '@humanlayer/ui/runtime/icon'
import { opaque } from '@humanlayer/ui/runtime/opaque'
import { Schema } from 'effect'
import { Gauge } from 'lucide'

import { formatUsagePercent, formatUsageReset } from './format-usage-reset'
import { UsageLimitBars } from './UsageLimitBars'

export const UsageLimitBadgeProps = Schema.Struct({
	limits: opaque<ClaudeUsageLimits | null | undefined>(),
	hostName: Schema.optional(Schema.NullOr(Schema.String)),
	className: Schema.optional(Schema.String),
})

// `UsageLimitBadge(h, { props: { limits, hostName, className } })`: the most constrained window with a tooltip of every window.
export const UsageLimitBadge = Html.component({
	name: 'UsageLimitBadge',
	props: UsageLimitBadgeProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { limits, hostName, className } = h.props
		const worst = mostConstrainedUsageWindow(limits)
		if (!worst || !limits) {
			return h.text('')
		}
		const reset = formatUsageReset(worst.window.resets_at)
		const tone =
			worst.severity === 'rejected'
				? 'border-[var(--terminal-error)] text-[var(--terminal-error)]'
				: 'border-[var(--terminal-warning)] text-[var(--terminal-warning)]'
		const label = usageWindowLabel(worst.id)
		const percent = formatUsagePercent(worst.window.used_percent)
		const badge = Badge(h, {
			element: h.span.attrs({ tabindex: '0', 'aria-label': `${label} usage limit ${percent} used` }),
			variant: 'outline',
			class: cn('font-mono text-[10px] gap-1 uppercase tracking-wider', tone, className),
		})

		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipSpanTrigger(tooltip, badge).children(
					Icon(h, 'Gauge', Gauge, { class: 'h-3 w-3' }),
					`${label} · ${percent}`,
					TooltipContent(h, tooltip, {
						class: 'font-mono text-xs w-80',
						children: [
							h.p
								.class('mb-2')
								.children(
									`Claude usage${hostName ? ` on ${hostName}` : ''}${reset ? ` · ${label} resets ${reset}` : ''}`,
								),
							UsageLimitBars(h, { limits }),
						],
					}),
				),
		})
	},
})
