import { type Component, Mount } from '@effect/ui'
import { Effect, Stream } from 'effect'

import { startWindowDrag } from '@/integrations/electron/window'
import { isElectron } from '@/lib/utils'

// `useTabWindowDrag()`: the hook's returned `onPointerDown` and its unmount cleanup. Put it on the tab trigger button:
// `h.button.onMount(TrackTabWindowDrag())` (an element takes one mount, so a trigger with another mount needs one that does both).
// Tauri uses the trigger's drag-region attribute; Electron must keep it clickable.
export const TrackTabWindowDrag = Mount.makeStream('TrackTabWindowDrag', { args: {} }, (node: HTMLElement) =>
	Stream.callback<Component.Noop>(
		Effect.fnUntraced(function* () {
			let cleanup: (() => void) | undefined
			const onPointerDown = (event: PointerEvent) => {
				if (
					!isElectron() ||
					event.pointerType !== 'mouse' ||
					!event.isPrimary ||
					event.button !== 0 ||
					event.ctrlKey
				) {
					return
				}
				cleanup?.()

				const target = node
				const pointerId = event.pointerId
				const listeners = new AbortController()
				// Keep receiving release/cancel even after the cursor leaves the tab/window.
				target.setPointerCapture(pointerId)
				const endDrag = startWindowDrag()
				const stop = () => {
					cleanup = undefined
					listeners.abort()
					endDrag()
					if (target.hasPointerCapture(pointerId)) {
						target.releasePointerCapture(pointerId)
					}
				}
				const onPointerEnd = (ended: PointerEvent) => {
					if (ended.pointerId === pointerId) {
						stop()
					}
				}
				const onPointerMove = (moved: PointerEvent) => {
					// Recover if the mouse was released outside the app without a pointerup.
					if (moved.pointerId === pointerId && (moved.buttons & 1) === 0) {
						stop()
					}
				}
				const options = { signal: listeners.signal }
				target.addEventListener('lostpointercapture', onPointerEnd, options)
				window.addEventListener('pointerup', onPointerEnd, options)
				window.addEventListener('pointercancel', onPointerEnd, options)
				window.addEventListener('pointermove', onPointerMove, options)
				window.addEventListener('blur', stop, options)
				window.addEventListener('pagehide', stop, options)
				cleanup = stop
				// Do not preventDefault: the tab still selects/focuses on mousedown.
			}
			yield* Effect.acquireRelease(
				Effect.sync(() => node.addEventListener('pointerdown', onPointerDown)),
				() =>
					Effect.sync(() => {
						node.removeEventListener('pointerdown', onPointerDown)
						cleanup?.()
					}),
			)
		}),
	),
)
