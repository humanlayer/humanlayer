import type { CheckRowType } from '@humanlayer/streams/pr-status'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { PullRequestChecksBlock as PullRequestChecksBlockUi } from './PullRequestChecksBlock.ui'
import type { CheckSelection, PrPromptDeliveryKind } from './usePrPromptDelivery'

/**
 * What a control that emits a prompt needs to know: whether the session's agent takes it now,
 * later, or not at all, and which press is in flight so that one can say so.
 */
export interface CheckDeliveryControls {
	readonly kind: PrPromptDeliveryKind
	readonly pending: boolean
	readonly pendingSelection: CheckSelection | undefined
	readonly error: string | null
	readonly sendChecks: (selection: CheckSelection) => void
}

export interface PullRequestChecksBlockProps {
	checks: CheckRowType[]
	/** Absent where there is no session to prompt, as on a task page: no send control renders. */
	delivery?: CheckDeliveryControls | null
}

export const PullRequestChecksBlock: FC<PullRequestChecksBlockProps> = ({ checks, delivery = null }) => {
	if (checks.length === 0) return null
	return (
		<Island
			component={PullRequestChecksBlockUi}
			props={{
				checks,
				delivery:
					delivery === null
						? null
						: {
								kind: delivery.kind,
								pending: delivery.pending,
								pendingSelection: delivery.pendingSelection,
								error: delivery.error,
							},
			}}
			onEmit={(event) => delivery?.sendChecks(event.selection)}
		/>
	)
}
