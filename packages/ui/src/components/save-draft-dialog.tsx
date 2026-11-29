import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SaveDraftDialog as SaveDraftDialogUi, SaveDraftDialogEvents } from './save-draft-dialog.ui'

export interface SaveDraftDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onSave: () => void | Promise<void>
	onDiscard: () => void
	/** Optional hotkey scope for proper scope-based hotkey handling */
	hotkeyScope?: string
}

export function SaveDraftDialog({ open, onOpenChange, onSave, onDiscard, hotkeyScope }: SaveDraftDialogProps) {
	return (
		<Island
			component={SaveDraftDialogUi}
			props={{ open, hotkeyScope }}
			onEmit={(event) =>
				SaveDraftDialogEvents.match(event, {
					// The dialog closes once the save settles.
					RequestedSave: () => {
						void (async () => {
							await onSave()
							onOpenChange(false)
						})()
					},
					RequestedDiscard: () => onDiscard(),
					RequestedClose: () => onOpenChange(false),
				})
			}
		/>
	)
}
