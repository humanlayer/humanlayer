import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SessionNextStepIndicator } from '../SessionNextStepIndicator.ui'

const PairMessage = UiSchema.TaggedEnum({ ClickedNextStep: {} })

export const SessionNextStepIndicatorPairProps = Schema.Struct({
	sessionStatus: Schema.String,
	isRunning: Schema.Boolean,
	mostRecentNextStepLabel: Schema.optional(Schema.String),
	isAutoAdvanceEnabled: Schema.Boolean,
	autoAdvanceNextStepName: Schema.optional(Schema.String),
	siblingSessionId: Schema.NullOr(Schema.String),
})

// The port in the card the session page draws it in: a positioned box the indicator floats at the bottom of.
export const SessionNextStepIndicatorPairDemo = Html.component({
	name: 'SessionNextStepIndicatorPairDemo',
	props: SessionNextStepIndicatorPairProps,
	model: Schema.Struct({}),
	message: PairMessage,
}).make({
	init: () => ({}),
	update: { ClickedNextStep: ($) => $.model },
	view: (h) => {
		const props = h.props
		return h.div.class('relative h-40 w-[480px] border').children(
			SessionNextStepIndicator(h, {
				sessionStatus: props.sessionStatus,
				isRunning: props.isRunning,
				nextStepEventIds: ['event-1'],
				mostRecentNextStepLabel: props.mostRecentNextStepLabel,
				isAutoAdvanceEnabled: props.isAutoAdvanceEnabled,
				autoAdvanceNextStepName: props.autoAdvanceNextStepName,
				siblingSessionId: props.siblingSessionId,
				dismissedNextStepEventId: null,
				virtualizerRef: { current: null },
				scrollContainerRef: { current: null },
				onScrollToNextStep: PairMessage.ClickedNextStep(),
			}),
		)
	},
})
