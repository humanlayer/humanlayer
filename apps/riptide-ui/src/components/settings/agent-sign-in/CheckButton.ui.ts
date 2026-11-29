import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { RefreshCw } from 'lucide'

// `onClick` is the message a click sends.
export const CheckButton = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly isChecking: boolean
		readonly primary?: boolean | undefined
		readonly onClick: NoInfer<Msg>
		readonly children: C
	},
) =>
	Button(h, { type: 'button', variant: input.primary === true ? 'default' : 'secondary', size: 'xs' })
		.disabled(input.isChecking)
		.on('click', input.onClick)
		.children(
			Icon(h, 'RefreshCw', RefreshCw, { class: cn('size-3', input.isChecking && 'animate-spin') }),
			' ',
			input.children,
		)
