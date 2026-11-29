import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'

type ToastVariant = 'default' | 'success' | 'error' | 'warning' | 'info'

const BUTTON_COLOR_CLASSES = {
	success: {
		action: 'bg-background text-[var(--terminal-success)] border-[var(--terminal-success)] hover:bg-[var(--terminal-success)] hover:text-background focus-visible:border-[var(--terminal-success)] focus-visible:ring-[var(--terminal-success)]/50',
		cancel: 'bg-transparent text-[var(--terminal-success)] border-[var(--terminal-success)] hover:bg-[var(--terminal-success)] hover:text-background focus-visible:border-[var(--terminal-success)] focus-visible:ring-[var(--terminal-success)]/50',
	},
	error: {
		action: 'bg-background text-[var(--terminal-error)] border-[var(--terminal-error)] hover:bg-[var(--terminal-error)] hover:text-background focus-visible:border-[var(--terminal-error)] focus-visible:ring-[var(--terminal-error)]/50',
		cancel: 'bg-transparent text-[var(--terminal-error)] border-[var(--terminal-error)] hover:bg-[var(--terminal-error)] hover:text-background focus-visible:border-[var(--terminal-error)] focus-visible:ring-[var(--terminal-error)]/50',
	},
	warning: {
		action: 'bg-background text-[var(--terminal-warning)] border-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)] hover:text-background focus-visible:border-[var(--terminal-warning)] focus-visible:ring-[var(--terminal-warning)]/50',
		cancel: 'bg-transparent text-[var(--terminal-warning)] border-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)] hover:text-background focus-visible:border-[var(--terminal-warning)] focus-visible:ring-[var(--terminal-warning)]/50',
	},
	info: {
		action: 'bg-background text-[var(--terminal-accent)] border-[var(--terminal-accent)] hover:bg-[var(--terminal-accent)] hover:text-background focus-visible:border-[var(--terminal-accent)] focus-visible:ring-[var(--terminal-accent)]/50',
		cancel: 'bg-transparent text-[var(--terminal-accent)] border-[var(--terminal-accent)] hover:bg-[var(--terminal-accent)] hover:text-background focus-visible:border-[var(--terminal-accent)] focus-visible:ring-[var(--terminal-accent)]/50',
	},
} as const

const colorClassesOf = (variant: ToastVariant) =>
	variant === 'default' ? { action: '', cancel: '' } : BUTTON_COLOR_CLASSES[variant]

interface ToastAction<Msg, L> {
	readonly label: L
	readonly onClick: () => NoInfer<Msg> | undefined
}

// Toast action buttons with equal width distribution: `CodeLayerToastButtons(h, { action: { label: ['Retry'], onClick: () => msg }, cancel, variant, toastId })`.
export const CodeLayerToastButtons = <Msg, A extends View.Children<Msg>, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly action?: ToastAction<Msg, A> | undefined
		readonly cancel?: ToastAction<Msg, C> | undefined
		readonly variant?: ToastVariant | undefined
		readonly toastId?: string | undefined
	},
) => {
	const { action, cancel, toastId } = input
	const variant = input.variant ?? 'default'
	const hasBothButtons = action && cancel
	const colorClasses = colorClassesOf(variant)

	return h.div.class('flex gap-2 w-full mt-3').children(
		cancel &&
			Button(h, {
				variant: variant === 'default' ? 'outline' : undefined,
				size: 'sm',
				class: `${hasBothButtons ? 'flex-1' : 'w-full'} uppercase ${colorClasses.cancel}`,
			})
				.attrs({ 'data-button': 'true', 'data-cancel': 'true', 'data-toast-id': toastId })
				.on('click', () => cancel.onClick())
				.children(cancel.label),
		action &&
			Button(h, {
				variant: variant === 'default' ? 'default' : undefined,
				size: 'sm',
				class: `${hasBothButtons ? 'flex-1' : 'w-full'} uppercase ${colorClasses.action}`,
			})
				.attrs({ 'data-button': 'true', 'data-action': 'true', 'data-toast-id': toastId })
				.on('click', () => action.onClick())
				.children(action.label),
	)
}
