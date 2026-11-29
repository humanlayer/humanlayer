import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { WifiOff } from 'lucide'

// `HostOfflineBadge(h, { hostName, class, action: [button] })` returns the row's builder. The badge's tooltip is a headless owner: give it a `key` when the caller draws two of these.
export const HostOfflineBadge = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly hostName?: string | null | undefined
		readonly class?: string | undefined
		readonly action: C
	},
) =>
	h.div.class('flex items-center gap-2').children(
		Tooltip(h, {
			key: input.key,
			props: {},
			view: (tooltip) =>
				TooltipSpanTrigger(
					tooltip,
					Badge(h, { variant: 'destructive', class: cn('font-mono text-xs gap-1', input.class) }),
				).children(
					Icon(h, 'WifiOff', WifiOff, { class: 'h-3 w-3' }),
					'HOST OFFLINE',
					TooltipContent(h, tooltip, {
						class: 'font-mono text-xs',
						children: [
							h.p.children(
								input.hostName
									? `The daemon on "${input.hostName}" is not running.`
									: 'The daemon for this session is not running.',
							),
							h.p
								.class('text-muted-foreground mt-1')
								.children('Start the daemon to continue this session.'),
						],
					}),
				),
		}),
		input.action,
	)
