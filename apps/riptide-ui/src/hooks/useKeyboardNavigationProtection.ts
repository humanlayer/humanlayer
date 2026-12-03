import { Effect, Stream } from 'effect'

// `useKeyboardNavigationProtection(delay)`: mouse events are ignored for `delay` ms after each keyboard navigation,
// so content scrolling under a stationary cursor cannot override the focus the keys set.
//
// Keep a `KeyboardNavigationProtection` in the owner's Model (start it with `initKeyboardNavigationProtection`).
// Run `startKeyboardNavigation` in `update` on every j/k, and declare the Subscription only while `navigating`, keyed
// on `generation`: each new key press restarts the timer, as the hook's `clearTimeout` did.
//   Subscription.make('keyboard-navigation', [generation], ([generation]) =>
//     keyboardNavigationEndStream().pipe(Stream.map(() => EndedKeyboardNavigation({ generation }))))
// The owner's view does not depend on these fields, so the press does not redraw it.
export interface KeyboardNavigationProtection {
	readonly navigating: boolean
	readonly generation: number
}

export const KEYBOARD_NAVIGATION_DELAY_MS = 300

export const initKeyboardNavigationProtection: KeyboardNavigationProtection = { navigating: false, generation: 0 }

export const startKeyboardNavigation = (state: KeyboardNavigationProtection): KeyboardNavigationProtection => ({
	navigating: true,
	generation: state.generation + 1,
})

// Ignore an end for a press that a newer press replaced.
export const endKeyboardNavigation = (
	state: KeyboardNavigationProtection,
	generation: number,
): KeyboardNavigationProtection =>
	generation === state.generation ? { navigating: false, generation: state.generation } : state

export const shouldIgnoreMouseEvent = (state: KeyboardNavigationProtection): boolean => state.navigating

// Emits once, `delay` ms after the Subscription starts.
export const keyboardNavigationEndStream = (delay: number = KEYBOARD_NAVIGATION_DELAY_MS): Stream.Stream<void> =>
	Stream.fromEffect(Effect.sleep(delay))
