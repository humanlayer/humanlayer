import { playgroundActionForKeyEvent, type PlaygroundAction } from '@humanlayer/ui/components/hotkey-playground.ui'
import { Effect, Queue, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const PLAYGROUND_KEYS = 'j,k,h,l,s,r,enter,down,up,left,right,shift+h,shift+l,shift+s,shift+left,shift+right'

// `useHotkeyPlayground({ open, enabled })` as two Streams of `PlaygroundAction`, reduced in `update` with
// `playgroundReducer` (the hook's `useReducer`). The Model holds `opaque<PlaygroundState>()` starting at
// `initialPlaygroundState`; `reset` is the `{ type: 'reset' }` action.
//
// Movement keys, under the HOTKEY_HELP scope. Declare only while the hook was `enabled`:
//   enabled && Subscription.make('hotkey-playground-keys', playgroundKeyStream().pipe(Stream.map(Dispatched)))
export const playgroundKeyStream = (): Stream.Stream<PlaygroundAction> =>
	appHotkeyStream(PLAYGROUND_KEYS, {
		scopes: [HOTKEY_SCOPES.HOTKEY_HELP],
		enableOnFormTags: false,
		preventDefault: (event) => playgroundActionForKeyEvent(event) !== null,
	}).pipe(
		Stream.flatMap((press) => {
			const action = playgroundActionForKeyEvent({
				key: press.key,
				shiftKey: press.shift,
				metaKey: press.meta,
				ctrlKey: press.ctrl,
				altKey: press.alt,
			})
			return action === null ? Stream.empty : Stream.make(action)
		}),
	)

// Escape, intercepted on `window` in the capture phase so the dialog's own handler never sees it. The hook read the
// latest `open`, `enabled` and state from a ref; declare this Subscription only while
// `open && enabled && playgroundConsumesEscape(state)`, so every Escape it sees is one the playground swallows:
//   open && enabled && playgroundConsumesEscape(model.state) &&
//     Subscription.make('hotkey-playground-escape', playgroundEscapeStream().pipe(Stream.map(Dispatched)))
export const playgroundEscapeStream = (): Stream.Stream<PlaygroundAction> =>
	Stream.callback<PlaygroundAction>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKeyDown = (event: KeyboardEvent) => {
					if (event.key !== 'Escape') {
						return
					}
					event.preventDefault()
					event.stopImmediatePropagation()
					Queue.offerUnsafe(queue, { type: 'escape' })
				}
				window.addEventListener('keydown', onKeyDown, { capture: true })
				return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
			}),
			(stop) => Effect.sync(stop),
		),
	)
