import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	InterruptConfirmDialog as InterruptConfirmDialogUi,
	InterruptConfirmDialogEvents,
} from './InterruptConfirmDialog.ui'

export interface RunningSubAgent {
	id: string
	displayName: string
	description: string
	toolCallCount: number
}

export interface InterruptConfirmDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	onConfirm: () => void
	onCancel: () => void
	runningSubAgents: RunningSubAgent[]
	silenced: boolean
	onSilencedChange: (silenced: boolean) => void
}

export function InterruptConfirmDialog({
	open,
	onOpenChange,
	onConfirm,
	onCancel,
	runningSubAgents,
	silenced,
	onSilencedChange,
}: InterruptConfirmDialogProps) {
	return (
		<Island
			component={InterruptConfirmDialogUi}
			props={{ open, runningSubAgents, silenced }}
			onEmit={(event) =>
				InterruptConfirmDialogEvents.match(event, {
					RequestedSilence: () => onSilencedChange(true),
					Confirmed: () => onConfirm(),
					Cancelled: () => onCancel(),
					RequestedClose: () => onOpenChange(false),
				})
			}
		/>
	)
}
