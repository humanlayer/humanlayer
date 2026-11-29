import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	HostUpdateConfirmDialog as HostUpdateConfirmDialogUi,
	HostUpdateConfirmDialogEvents,
} from './HostUpdateConfirmDialog.ui'

type HostUpdateConfirmDialogProps = {
	open: boolean
	targetDaemonVersion: string
	activeSessionCount: number
	oldSelfUpdater: boolean
	onOpenChange: (open: boolean) => void
	onConfirm: () => void
}

export function HostUpdateConfirmDialog({
	open,
	targetDaemonVersion,
	activeSessionCount,
	oldSelfUpdater,
	onOpenChange,
	onConfirm,
}: HostUpdateConfirmDialogProps) {
	return (
		<Island
			component={HostUpdateConfirmDialogUi}
			props={{ open, targetDaemonVersion, activeSessionCount, oldSelfUpdater }}
			onEmit={(event) =>
				HostUpdateConfirmDialogEvents.match(event, {
					RequestedClose: () => onOpenChange(false),
					Confirmed: () => onConfirm(),
				})
			}
		/>
	)
}
