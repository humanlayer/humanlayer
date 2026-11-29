import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema } from 'effect'

import { claimPointerFocusArea, claimRightPaneFromWheel } from './keyboard-area-arbitration'

/** Draws nothing: the sole document-level owner of spatial pointer/wheel keyboard arbitration. */
export const KeyboardAreaArbiter = Html.component({
	name: 'KeyboardAreaArbiter',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [
		Subscription.make(
			'keyboard-area-arbitration',
			heldStream({
				hold: () => {
					document.addEventListener('pointerdown', claimPointerFocusArea, true)
					document.addEventListener('wheel', claimRightPaneFromWheel, { capture: true, passive: true })
					return () => {
						document.removeEventListener('pointerdown', claimPointerFocusArea, true)
						document.removeEventListener('wheel', claimRightPaneFromWheel, true)
					}
				},
			}),
		),
	],
	view: (h) => h.text(''),
})
