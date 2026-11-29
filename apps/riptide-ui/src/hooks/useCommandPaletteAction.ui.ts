import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import type { CommandPaletteAction } from './stores/commandPaletteStore'
import { registerOrUpdate, unregister } from './useCommandPaletteAction'

// `useCommandPaletteAction(action)`, which had two effects, as a token, a held Stream and a Command.
//
// The registry is the hook's own (`useCommandPaletteAction.ts`), so ported and React registrations stack in one list.
// An action's `icon` is a React component: until the palette is ported, register actions that have none, or add the
// icon through a React adapter.
export type CommandPaletteActionToken = symbol

// The hook's `useRef(Symbol(action.id))`: make it once, in `init`, and keep it in the Model.
export const commandPaletteActionToken = (id: string): CommandPaletteActionToken => Symbol(id)

// The first effect: the action is registered while the Subscription is declared, and removed when it stops. Declare
// it only while `action.enabled !== false`, keyed on `[action.id]`:
//   Subscription.make('palette-action', [id], ([id]) => commandPaletteActionStream(model.token, actionFor(id)))
export const commandPaletteActionStream = (
	token: CommandPaletteActionToken,
	action: CommandPaletteAction,
): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			registerOrUpdate(token, action)
			return () => unregister(token, action.id)
		},
	})

// The second effect: the registered action follows its latest label, icon, shortcut and handler. Run it as a Command
// from `update` whenever one of them changes, and skip it while `action.enabled === false`.
export const updateCommandPaletteAction = (token: CommandPaletteActionToken, action: CommandPaletteAction) =>
	Effect.sync(() => {
		if (action.enabled === false) {
			return
		}
		registerOrUpdate(token, action)
	})
