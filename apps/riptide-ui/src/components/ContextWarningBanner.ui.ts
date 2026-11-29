import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { X } from 'lucide'

// `ContextWarningBanner(h, { onDismiss: () => msg })`; give each one drawn twice under one parent its own `key`.
export const ContextWarningBanner = <Msg>(
	h: Html.H<Msg>,
	input: { readonly key?: string | undefined; readonly onDismiss: () => NoInfer<Msg> | undefined },
) =>
	h.span
		.class('font-mono text-xs uppercase tracking-wider text-[var(--terminal-warning)] flex items-center gap-1')
		.children(
			'Context window is filling up. Continue in a new session for best results.',
			Tooltip(h, {
				key: input.key,
				props: {},
				view: (tooltip) =>
					TooltipTrigger(
						tooltip,
						Button(h, {
							size: 'sm',
							variant: 'ghost',
							class: 'h-5 px-1 border border-transparent text-[var(--terminal-warning)] hover:text-[var(--terminal-warning)] hover:bg-[color-mix(in_srgb,var(--terminal-warning)_15%,transparent)] hover:border-[var(--terminal-warning)]',
						})
							.on('click', () => input.onDismiss())
							.attr('aria-label', 'Dismiss'),
					).children(
						Icon(h, 'X', X, { class: 'h-3 w-3' }),
						TooltipContent(h, tooltip, {
							class: 'bg-[var(--terminal-warning)] text-black',
							arrowClass: 'bg-[var(--terminal-warning)] fill-[var(--terminal-warning)]',
							children: [h.p.children('Hide in all sessions for 7 days')],
						}),
					),
			}),
		)
