import { Island } from '@humanlayer/ui/effect-ui/Island'

import { NextStepIndicatorShellDemo as NextStepIndicatorShellDemoUi } from './next-step-indicator-shell-demo.ui'

export interface NextStepIndicatorShellDemoProps {
	/** IDs of the fixture rows that are "next-step events" — the last one drives indicator visibility. */
	nextStepEventIds: string[]
	/** Mirrors the dismissed-id selector behavior. */
	dismissedEventId: string | null
	isReadyForInput: boolean
	/** Number of fixture rows to render. */
	rowCount?: number
}

/**
 * ShellDemo: hosts the real <NextStepIndicator /> over a real virtualizer
 * with paddingEnd driven by the same visibility rule used in production. Lets
 * a reviewer confirm that the bottom-most fixture row is fully readable above
 * the floating bar when the indicator is visible.
 */
export function NextStepIndicatorShellDemo({
	nextStepEventIds,
	dismissedEventId,
	isReadyForInput,
	rowCount = 40,
}: NextStepIndicatorShellDemoProps) {
	return (
		<Island
			component={NextStepIndicatorShellDemoUi}
			props={{ nextStepEventIds, dismissedEventId, isReadyForInput, rowCount }}
		/>
	)
}
