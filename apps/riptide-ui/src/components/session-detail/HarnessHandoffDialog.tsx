import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'

import { HarnessHandoffDialog as HarnessHandoffDialogUi } from './HarnessHandoffDialog.ui'

export interface HarnessHandoffDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	targetLabel: string
	modelOptions: ReadonlyArray<{ value: string; label: string }>
	pending: boolean
	onConfirm: (input: { model: string; includeToolCalls: boolean }) => void
}

export function HarnessHandoffDialog({
	open,
	onOpenChange,
	targetLabel,
	modelOptions,
	pending,
	onConfirm,
}: HarnessHandoffDialogProps) {
	return (
		<Island
			component={HarnessHandoffDialogUi}
			props={{ open, targetLabel, modelOptions, pending }}
			onEmit={(event) =>
				Match.value(event).pipe(
					Match.tag('RequestedClose', () => onOpenChange(false)),
					Match.tag('Confirmed', ({ model, includeToolCalls }) => onConfirm({ model, includeToolCalls })),
					Match.exhaustive,
				)
			}
		/>
	)
}
