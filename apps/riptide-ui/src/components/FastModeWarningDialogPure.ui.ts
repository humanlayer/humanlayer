import { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { TriangleAlert, Zap } from 'lucide'

const confirmShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘+ENTER' : 'Ctrl+ENTER'

// A controlled dialog: `FastModeWarningDialogPure(h, { open, dontAskAgain, onOpenChange, onConfirm, onDontAskAgainChange })`, each callback returning the caller's message.
// The dialog draws in place (top layer) and nothing while closed; give each one drawn twice under one parent its own `key`.
export const FastModeWarningDialogPure = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly open: boolean
		readonly dontAskAgain: boolean
		readonly onOpenChange: (open: boolean) => NoInfer<Msg> | undefined
		readonly onConfirm: (dontAskAgain: boolean) => NoInfer<Msg> | undefined
		readonly onDontAskAgainChange: (checked: boolean) => NoInfer<Msg> | undefined
	},
) =>
	Dialog(h, {
		key: input.key,
		props: { open: input.open, finalFocus: false },
		onEmit: {
			RequestedOpen: () => undefined,
			// onPointerDownOutside preventDefault: a press outside leaves the dialog open.
			RequestedClose: ({ reason }) => (reason === 'outside-press' ? undefined : input.onOpenChange(false)),
		},
		view: (dialog) =>
			DialogContent(h, dialog, {
				class: 'overflow-hidden',
				style: { width: 'min(90%, 35rem)', maxWidth: 'min(90%, 35rem)' },
				children: [
					DialogHeader(h).children(
						DialogTitle(h, dialog, {
							class: 'flex items-center gap-2 text-[var(--terminal-warning)] text-base font-bold',
						}).children(
							Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4' }),
							'Enable ',
							h.strong.children('Fast Mode'),
							'?',
						),
						DialogDescription(h, dialog, { class: 'space-y-2' }).children(
							h.p.children(
								'Fast Mode prioritizes throughput by routing your session to the priority tier.',
							),
							h.p
								.class('text-[var(--terminal-warning)] font-semibold')
								.children('This may incur 2–4× usage charges compared to standard requests.'),
						),
					),
					h.p
						.class('text-muted-foreground text-xs')
						.children(
							'Toggle at any time with the ',
							Icon(h, 'Zap', Zap, { class: 'inline h-3.5 w-3.5 align-text-bottom' }),
							' button next to the model selector.',
						),
					h.div.class('flex items-center gap-2').children(
						Checkbox(h, {
							key: 'dont-ask-again',
							id: 'dont-show-fast-mode-again',
							checked: input.dontAskAgain,
							onCheckedChange: (checked) => input.onDontAskAgainChange(checked),
						}),
						Label(h, { class: 'cursor-pointer text-muted-foreground text-sm' })
							.attr('for', 'dont-show-fast-mode-again')
							.children("Don't ask me again"),
					),
					DialogFooter(h).children(
						Button(h, { variant: 'secondary' })
							.on('click', () => input.onOpenChange(false))
							.children(
								'Cancel',
								' ',
								KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc'),
							),
						Button(h, {
							variant: 'outline',
							class: 'border-[var(--terminal-warning)] text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)] hover:text-background focus-visible:border-[var(--terminal-warning)] focus-visible:ring-[var(--terminal-warning)]/50',
						})
							.on('click', () => input.onConfirm(input.dontAskAgain))
							.children(
								'Enable Fast Mode',
								KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(confirmShortcut()),
							),
					),
				],
			}) ?? View.text(''),
	})
