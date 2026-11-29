import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'

import { RenameSessionDialog as RenameSessionDialogUi } from './RenameSessionDialog.ui'

interface RenameSessionDialogProps {
	sessionId: string | null
	currentName: string
	isOpen: boolean
	onOpenChange: (open: boolean) => void
	onSave: (sessionId: string, name: string) => void
}

export function RenameSessionDialog({
	sessionId,
	currentName,
	isOpen,
	onOpenChange,
	onSave,
}: RenameSessionDialogProps) {
	return (
		<Island
			component={RenameSessionDialogUi}
			props={{ sessionId, currentName, isOpen }}
			onEmit={(event) => {
				if (Predicate.isTagged(event, 'Saved')) {
					onSave(event.sessionId, event.name)
					return
				}
				onOpenChange(false)
			}}
			islandKey={sessionId ?? 'none'}
		/>
	)
}
