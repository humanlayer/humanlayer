import { Island } from '@humanlayer/ui/effect-ui/Island'

import { IterateConfirmDialog as IterateConfirmDialogUi, IterateConfirmDialogEvents } from './iterate-confirm-dialog.ui'

export interface IterateConfirmDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onConfirm: () => void
	silenced: boolean
	onSilencedChange: (silenced: boolean) => void
	hotkeyScope?: string
}

export function IterateConfirmDialog({
	open,
	onOpenChange,
	onConfirm,
	silenced,
	onSilencedChange,
	hotkeyScope,
}: IterateConfirmDialogProps) {
	return (
		<Island
			component={IterateConfirmDialogUi}
			props={{ open, silenced, hotkeyScope }}
			onEmit={(event) =>
				IterateConfirmDialogEvents.match(event, {
					RequestedSilence: () => onSilencedChange(true),
					Confirmed: () => onConfirm(),
					RequestedClose: () => onOpenChange(false),
				})
			}
		/>
	)
}
