import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ResolutionHint } from '@/hooks/stores/newTaskFormStore'

import { OperationStatusRow as OperationStatusRowUi, OperationStatusRowEvents } from './OperationStatusRow.ui'

export type OperationStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped'

interface OperationStatusRowProps {
	name: string
	status: OperationStatus
	errorMessage?: string
	resolutionHint?: ResolutionHint
	command?: string
	onRetry?: () => void
	onSkip?: () => void
}

export function OperationStatusRow({
	name,
	status,
	errorMessage,
	resolutionHint,
	command,
	onRetry,
	onSkip,
}: OperationStatusRowProps) {
	return (
		<Island
			component={OperationStatusRowUi}
			props={{
				name,
				status,
				errorMessage,
				resolutionHint,
				command,
				canRetry: onRetry !== undefined,
				canSkip: onSkip !== undefined,
			}}
			onEmit={(event) =>
				OperationStatusRowEvents.match(event, {
					RequestedRetry: () => onRetry?.(),
					RequestedSkip: () => onSkip?.(),
				})
			}
		/>
	)
}
