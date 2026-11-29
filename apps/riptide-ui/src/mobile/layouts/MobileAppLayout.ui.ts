import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Schema } from 'effect'

// `useVirtualKeyboardInset()`: publishes the overlap between the layout viewport and `window.visualViewport` as
// `--keyboard-inset` on <html>, and removes it when the layout goes away.
const holdKeyboardInset = () => {
	const vv = window.visualViewport
	if (!vv) {
		return () => {}
	}
	const root = document.documentElement
	const update = () => {
		const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
		root.style.setProperty('--keyboard-inset', `${inset}px`)
	}
	update()
	vv.addEventListener('resize', update)
	vv.addEventListener('scroll', update)
	return () => {
		vv.removeEventListener('resize', update)
		vv.removeEventListener('scroll', update)
		root.style.removeProperty('--keyboard-inset')
	}
}

/**
 * Full-height flex container for mobile pages.
 * Applies safe area insets for notched devices (iOS/Android).
 *
 * Height is `100dvh` minus `--keyboard-inset` so the bottom-anchored composer stays visible above the on-screen keyboard.
 * Draw it as `MobileAppLayout(h, { slots: { children: ... } })`.
 */
export const MobileAppLayout = Html.component({
	name: 'MobileAppLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: () => [Subscription.make('keyboard-inset', heldStream({ hold: holdKeyboardInset }))],
	view: (h) =>
		h.div
			.class('flex flex-col overflow-hidden bg-background text-foreground')
			.style({
				height: 'calc(100dvh - var(--keyboard-inset, 0px))',
				paddingTop: 'env(safe-area-inset-top)',
				paddingBottom: 'env(safe-area-inset-bottom)',
				paddingLeft: 'env(safe-area-inset-left)',
				paddingRight: 'env(safe-area-inset-right)',
			})
			.children(h.slots.children),
})
