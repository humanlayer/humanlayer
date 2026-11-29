import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { cn } from '@humanlayer/ui/lib/utils'

export interface LaunchDaemonEntryPointInput {
	readonly disabled?: boolean | undefined
	readonly variant?: 'link' | 'outline' | 'secondary' | undefined
	readonly class?: string | undefined
}

// Chain the click handler on the result: `LaunchDaemonEntryPoint(h, { variant: 'link' }).on('click', () => msg)`.
export const LaunchDaemonEntryPoint = <Msg>(h: Html.H<Msg>, input: LaunchDaemonEntryPointInput = {}) => {
	const variant = input.variant ?? 'outline'
	const computedClassName =
		variant === 'link'
			? cn('h-auto p-0 text-xs normal-case tracking-normal', input.class)
			: cn('h-7 px-2 normal-case tracking-normal', input.class)

	return Button(h, { type: 'button', variant, size: 'sm', class: computedClassName })
		.disabled(input.disabled ?? false)
		.children('Launch daemon')
}
