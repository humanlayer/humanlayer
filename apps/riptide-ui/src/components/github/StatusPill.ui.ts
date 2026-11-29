import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import type { IconNode } from 'lucide'

import { cn } from '@/lib/utils'

// The icon as the name lucide-react exports it plus lucide's node, as `Icon` takes them.
export type PillIcon = readonly [name: string, node: IconNode]

export interface PillStyleUi {
	readonly icon: PillIcon
	readonly label: string
	readonly className: string
}

/** Square, bordered, uppercase: one icon and one word, in the colour of what it says. */
export const StatusPill = <Msg>(h: Html.H<Msg>, input: PillStyleUi & { readonly testId?: string | undefined }) =>
	h.span
		.attrs({ 'data-testid': input.testId })
		.class(
			cn(
				'inline-flex shrink-0 items-center gap-1 rounded-none border px-1.5 py-0.5 font-mono text-xs uppercase tracking-wide',
				input.className,
			),
		)
		.children(Icon(h, input.icon[0], input.icon[1], { class: 'h-3 w-3 shrink-0' }), input.label)
