import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import { useFocusStore } from '@/hooks/stores/focusStore'

const MOUSE_MOVE_THRESHOLD = 5

export function createMouseMoveHandler(enableMouseFocus: () => void): (event: MouseEvent) => void {
	let lastPosition: { x: number; y: number } | null = null

	return (event: MouseEvent) => {
		const currentPosition = { x: event.clientX, y: event.clientY }

		if (lastPosition === null) {
			lastPosition = currentPosition
			return
		}

		const dx = Math.abs(currentPosition.x - lastPosition.x)
		const dy = Math.abs(currentPosition.y - lastPosition.y)

		if (dx > MOUSE_MOVE_THRESHOLD || dy > MOUSE_MOVE_THRESHOLD) {
			lastPosition = currentPosition
			enableMouseFocus()
		}
	}
}

const FocusSource = Schema.NullOr(Schema.Literals(['mouse', 'keyboard']))

const FocusSourceHandlerMessage = UiSchema.TaggedEnum({
	ChangedFocusSource: { focusSource: FocusSource },
})

// Draws nothing: `FocusSourceHandler(h, { key? })` only listens for the first real pointer move while focus is not mouse-driven.
export const FocusSourceHandler = Html.component({
	name: 'FocusSourceHandler',
	model: Schema.Struct({ focusSource: FocusSource }),
	message: FocusSourceHandlerMessage,
}).make({
	init: ($) => $.set({ focusSource: useFocusStore.getState().focusSource }),
	update: {
		ChangedFocusSource: ($, { focusSource }) => $.evolve({ focusSource }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'focus-source',
			zustandStream(useFocusStore, (state) => state.focusSource).pipe(
				Stream.map((focusSource) => FocusSourceHandlerMessage.ChangedFocusSource({ focusSource })),
			),
		),
		// The React effect re-ran on each focusSource change, which started a fresh handler.
		model.focusSource !== 'mouse' &&
			Subscription.make('mouse-move', [model.focusSource], () =>
				heldStream({
					hold: () => {
						const handleMouseMove = createMouseMoveHandler(() =>
							useFocusStore.getState().enableMouseFocus(),
						)
						document.addEventListener('mousemove', handleMouseMove, { passive: true })
						return () => {
							document.removeEventListener('mousemove', handleMouseMove)
						}
					},
				}),
			),
	],
	view: (h) => h.text(''),
})
