import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { applyZoomLevel } from '@/integrations/desktop/zoom'
import { isDesktop } from '@/lib/utils'

// While the lock is on, a ctrl+wheel never reaches the page (the webview would zoom with it).
const wheelLockStream = Stream.suspend(() =>
	heldStream({
		hold: () => {
			const handler = (event: WheelEvent) => {
				if (event.ctrlKey) {
					event.stopImmediatePropagation()
					event.preventDefault()
				}
			}
			window.addEventListener('wheel', handler, { capture: true, passive: false })
			return () => window.removeEventListener('wheel', handler, { capture: true })
		},
	}),
)

/**
 * Self-contained component that handles zoom level persistence and restoration.
 * Renders nothing - subscribes to the settings store and applies zoom changes
 * to the desktop webview. Handles both startup restore and live changes.
 */
export const ZoomHandler = Html.component({
	name: 'ZoomHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	subscriptions: () => [
		Subscription.make(
			'apply-zoom-level',
			zustandStream(useSettingsStore, (state) => state.zoomLevel).pipe(
				Stream.mapEffect((zoomLevel) =>
					isDesktop() ? Effect.ignore(Effect.tryPromise(() => applyZoomLevel(zoomLevel))) : Effect.void,
				),
				Stream.drain,
			),
		),
		Subscription.make(
			'lock-zoom-scroll',
			zustandStream(useSettingsStore, (state) => state.zoomScrollLockEnabled).pipe(
				Stream.switchMap((enabled) => (enabled && isDesktop() ? wheelLockStream : Stream.never)),
			),
		),
	],
	view: (h) => h.text(''),
})
