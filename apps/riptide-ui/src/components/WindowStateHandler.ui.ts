import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema } from 'effect'

import { cleanupWindowStateListeners, initWindowStateListeners } from '@/integrations/tauri/window'

/**
 * Self-contained component that handles window state persistence.
 * Renders nothing - just sets up the window state listeners.
 * Window restoration is handled in Rust during app setup.
 */
export const WindowStateHandler = Html.component({
	name: 'WindowStateHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [
		Subscription.make(
			'window-state-listeners',
			heldStream({
				hold: () => {
					void initWindowStateListeners()
					return () => cleanupWindowStateListeners()
				},
			}),
		),
	],
	view: (h) => h.text(''),
})
