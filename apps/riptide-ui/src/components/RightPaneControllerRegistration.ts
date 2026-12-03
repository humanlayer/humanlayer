import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { registerRightPaneController } from '@/components/right-pane-controller'

const RightPaneControllerRegistrationMessage = UiSchema.TaggedEnum({ CalledExpandController: {} })

export const RightPaneControllerRegistrationEvents = UiSchema.TaggedEnum({ RequestedExpand: {} })

// Registered while the Subscription is declared: whoever asks the controller to expand reaches the caller through `RequestedExpand`.
const controllerStream = Stream.callback<typeof RightPaneControllerRegistrationMessage.Type>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() =>
			registerRightPaneController({
				expand: () => {
					Queue.offerUnsafe(queue, RightPaneControllerRegistrationMessage.CalledExpandController())
				},
			}),
		),
		(unregister) => Effect.sync(unregister),
	),
)

// Registers the right pane's `expand` for the global controller. Draws nothing:
// `RightPaneControllerRegistration(h, { props: {}, onEmit: { RequestedExpand: () => msg } })`.
export const RightPaneControllerRegistration = Html.component({
	name: 'RightPaneControllerRegistration',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: RightPaneControllerRegistrationMessage,
	events: RightPaneControllerRegistrationEvents,
}).make({
	init: () => ({}),
	update: {
		CalledExpandController: ($) => $.emit(RightPaneControllerRegistrationEvents.RequestedExpand()),
	},
	subscriptions: () => [Subscription.make('register-right-pane-controller', controllerStream)],
	view: (h) => h.text(''),
})
