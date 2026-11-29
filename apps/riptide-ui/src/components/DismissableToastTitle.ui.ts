import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { X } from 'lucide'

// `DismissableToastTitle(h, { title: ['Archived'], description: [...], onDismiss: () => msg, titleClass })`.
export const DismissableToastTitle = <
	Msg,
	T extends View.Children<Msg>,
	D extends View.Children<Msg> | undefined = undefined,
>(
	h: Html.H<Msg>,
	input: {
		readonly title: T
		readonly description?: D
		readonly onDismiss: () => NoInfer<Msg> | undefined
		readonly titleClass?: string | undefined
	},
) =>
	h.div.class('flex flex-col gap-0.5 relative pr-6').children(
		h.button
			.attrs({ type: 'button', 'aria-label': 'Dismiss' })
			.class(
				'absolute -top-1 -right-1 p-1 text-muted-foreground hover:text-foreground hover:border hover:border-border cursor-pointer transition-colors',
			)
			.on('click', () => input.onDismiss())
			.children(Icon(h, 'X', X, { class: 'h-3 w-3' })),
		h.span.class(input.titleClass ?? 'font-bold').children(input.title),
		input.description !== undefined && input.description.length > 0
			? h.span.class('text-xs text-muted-foreground').children(input.description)
			: undefined,
	)
