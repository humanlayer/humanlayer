import type { Html } from '@effect/ui/html'

import { NextStepIndicator, NextStepIndicatorProps } from '@/components/NextStepIndicator.ui'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'

type NextStep = SessionDetailContextValue['nextStep']
type IndicatorProps = typeof NextStepIndicatorProps.Type

// What `useSessionDetail()` gave the React component, as input: the parent reads those values and passes them in.
export interface SessionNextStepIndicatorInput<Msg> {
	readonly sessionStatus: string
	readonly isRunning: boolean
	readonly nextStepEventIds: IndicatorProps['nextStepEventIds']
	readonly mostRecentNextStepLabel: string | undefined
	readonly isAutoAdvanceEnabled: boolean
	readonly autoAdvanceNextStepName: string | undefined
	readonly siblingSessionId: NextStep['siblingSessionId']
	readonly dismissedNextStepEventId: NextStep['dismissedNextStepEventId']
	readonly virtualizerRef: IndicatorProps['virtualizerRef']
	readonly scrollContainerRef: IndicatorProps['parentRef']
	// The message the indicator's click sends: scroll to the next-step row and dismiss.
	readonly onScrollToNextStep: Msg
}

/**
 * Render gate + label resolution for the floating NextStepIndicator on the
 * session detail page. Hidden while running; when auto-advance is enabled it
 * only renders once a sibling session exists ("View: <next step>") or the
 * session is waiting for input ("Auto-advancing...").
 *
 * Returns `undefined` while hidden. Draw it in the Card that wraps the conversation:
 * `SessionNextStepIndicator(h, { sessionStatus, isRunning, ..., onScrollToNextStep: Message.ClickedNextStep() })`.
 */
export const SessionNextStepIndicator = <Msg>(h: Html.H<Msg>, input: SessionNextStepIndicatorInput<Msg>) => {
	const { isRunning, isAutoAdvanceEnabled, siblingSessionId, autoAdvanceNextStepName } = input

	const shouldRender =
		!isRunning &&
		(!isAutoAdvanceEnabled ||
			(isAutoAdvanceEnabled && !siblingSessionId && input.sessionStatus === 'ready_for_input'))
	if (!shouldRender) {
		return undefined
	}

	return NextStepIndicator(h, {
		props: {
			nextStepEventIds: input.nextStepEventIds,
			dismissedEventId: input.dismissedNextStepEventId,
			isRunning,
			isReadyForInput: input.sessionStatus === 'ready_for_input',
			nextStepLabel:
				isAutoAdvanceEnabled && !siblingSessionId
					? undefined
					: siblingSessionId && autoAdvanceNextStepName
						? undefined
						: input.mostRecentNextStepLabel,
			labelOverride:
				isAutoAdvanceEnabled && !siblingSessionId
					? 'Auto-advancing...'
					: siblingSessionId && autoAdvanceNextStepName
						? `View: ${autoAdvanceNextStepName}`
						: undefined,
			virtualizerRef: input.virtualizerRef,
			parentRef: input.scrollContainerRef,
		},
		onEmit: { Clicked: () => input.onScrollToNextStep },
	})
}
