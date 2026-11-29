import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema } from 'effect'

import { useFocusStore } from '@/hooks/stores/focusStore'

export const SessionFocusSyncProps = Schema.Struct({ sessionId: Schema.String })

// Publishes the visible session to the focus store so global actions (e.g. the command palette archive action) target it;
// cleared when it goes. Draws nothing. Render it with `key: sessionId` or let the Subscription follow `sessionId`.
export const SessionFocusSync = Html.component({
	name: 'SessionFocusSync',
	props: SessionFocusSyncProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [
		Subscription.make('focused-session', [props.sessionId], ([sessionId]) =>
			heldStream({
				hold: () => {
					useFocusStore.getState().setFocusedSessionId(sessionId, 'keyboard')
					return () => {
						useFocusStore.getState().setFocusedSessionId(null, 'keyboard')
					}
				},
			}),
		),
	],
	view: (h) => h.text(''),
})
