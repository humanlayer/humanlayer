import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	ForceArchiveConfirmDialog as ForceArchiveConfirmDialogUi,
	ForceArchiveConfirmDialogEvents,
} from './ForceArchiveConfirmDialog.ui'

export interface ForceArchiveConfirmDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onConfirm: () => void
	onCancel: () => void
}

/**
 * Pure one-time "Force Archive" confirmation dialog for admins archiving a task
 * they don't own. No "don't ask again" checkbox — the one-time acknowledgement is
 * owned by the parent (persisted to `settingsStore.forceArchiveAcknowledged`), which
 * simply stops rendering this dialog after the first confirm.
 */
export function ForceArchiveConfirmDialog({ open, onOpenChange, onConfirm, onCancel }: ForceArchiveConfirmDialogProps) {
	return (
		<Island
			component={ForceArchiveConfirmDialogUi}
			props={{ open }}
			onEmit={(event) =>
				ForceArchiveConfirmDialogEvents.match(event, {
					Confirmed: () => onConfirm(),
					Cancelled: () => onCancel(),
					RequestedClose: () => onOpenChange(false),
				})
			}
		/>
	)
}
