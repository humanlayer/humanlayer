import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'

import { RenameTaskDialog as RenameTaskDialogUi } from './RenameTaskDialog.ui'

interface RenameTaskDialogProps {
	taskId: string | null
	currentName: string
	isOpen: boolean
	onOpenChange: (open: boolean) => void
	onSave: (taskId: string, name: string) => void
	/**
	 * When true, renders a destructive warning line under the title indicating the
	 * admin is renaming another user's session. No behavior change otherwise — the
	 * same dialog is reused for the owner sidebar rename (where this is omitted).
	 */
	isAdminOverride?: boolean
}

export function RenameTaskDialog({
	taskId,
	currentName,
	isOpen,
	onOpenChange,
	onSave,
	isAdminOverride,
}: RenameTaskDialogProps) {
	return (
		<Island
			component={RenameTaskDialogUi}
			props={{ taskId, currentName, isOpen, isAdminOverride }}
			onEmit={(event) => {
				if (Predicate.isTagged(event, 'Saved')) {
					onSave(event.taskId, event.name)
					return
				}
				onOpenChange(false)
			}}
			islandKey={taskId ?? 'none'}
		/>
	)
}
