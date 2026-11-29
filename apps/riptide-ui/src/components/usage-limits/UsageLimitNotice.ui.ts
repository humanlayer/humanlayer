import type { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageWindowLabel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Gauge, OctagonPause, X } from 'lucide'

import { formatUsagePercent, formatUsageReset } from './format-usage-reset'
import { dismissToneClass, limitReachedCopy } from './UsageLimitNotice'

const DismissButton = <Msg>(
	h: Html.H<Msg>,
	input: { readonly tone: keyof typeof dismissToneClass; readonly onDismiss: () => NoInfer<Msg> },
) =>
	Button(h, { size: 'sm', variant: 'ghost', class: cn('h-5 px-1', dismissToneClass[input.tone]) })
		.attr('aria-label', 'Dismiss')
		.on('click', () => input.onDismiss())
		.children(Icon(h, 'X', X, { class: 'h-3 w-3' }))

// `UsageLimitNotice(h, { limits, hostName, parked, onDismiss: () => msg, class })` is the notice, or `undefined` when there is nothing to say.
export const UsageLimitNotice = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly limits: ClaudeUsageLimits | null | undefined
		readonly hostName?: string | null | undefined
		readonly parked: boolean
		readonly onDismiss?: (() => NoInfer<Msg>) | undefined
		readonly class?: string | undefined
	},
) => {
	const { limits, hostName, parked, onDismiss } = input
	const worst = mostConstrainedUsageWindow(limits)
	if (!parked && !worst) {
		return undefined
	}

	const where = hostName ? ` on ${hostName}` : ''
	const window = worst ? usageWindowLabel(worst.id) : null
	const reset = formatUsageReset(worst?.window.resets_at)

	if (parked || worst?.severity === 'rejected') {
		const copy = limitReachedCopy({ limits, parked, where })
		return h.div
			.attr('role', 'status')
			.class(
				cn(
					'flex items-start gap-2 border border-[var(--terminal-error)]/50 bg-[color-mix(in_srgb,var(--terminal-error)_6%,transparent)] px-2.5 py-2 font-mono text-xs',
					input.class,
				),
			)
			.children(
				Icon(h, 'OctagonPause', OctagonPause, {
					class: 'mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--terminal-error)]',
				}),
				h.div
					.class('min-w-0 flex-1')
					.children(
						h.p.class('text-foreground').children(copy.title),
						h.p.class('text-muted-foreground').children(copy.body),
					),
				onDismiss && DismissButton(h, { tone: 'error', onDismiss }),
			)
	}

	return h.div
		.attr('role', 'status')
		.class(
			cn(
				'flex items-start gap-2 border border-[var(--terminal-warning)]/50 bg-[color-mix(in_srgb,var(--terminal-warning)_6%,transparent)] px-2.5 py-2 font-mono text-xs',
				input.class,
			),
		)
		.children(
			Icon(h, 'Gauge', Gauge, { class: 'mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--terminal-warning)]' }),
			h.div
				.class('min-w-0 flex-1')
				.children(
					h.p.class('text-foreground').children('Approaching the ', window, ' usage limit', where),
					h.p
						.class('text-muted-foreground')
						.children(
							worst ? `${formatUsagePercent(worst.window.used_percent)} used.` : '',
							reset ? ` Resets at ${reset}.` : '',
							' The agent keeps running until the limit is reached.',
						),
				),
			onDismiss && DismissButton(h, { tone: 'warning', onDismiss }),
		)
}
