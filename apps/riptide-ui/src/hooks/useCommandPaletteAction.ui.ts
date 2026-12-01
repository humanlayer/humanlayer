import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Stream } from 'effect'

import type { CommandPaletteAction } from './stores/commandPaletteStore'
import { registerOrUpdate, unregister } from './useCommandPaletteAction'

// `useCommandPaletteAction(action)`, which had two effects, as a token, a held Stream and a Command.
//
// The registry is the hook's own (`useCommandPaletteAction.ts`), so ported and React registrations stack in one list.
// An action's `icon` is a React component: until the palette is ported, register actions that have none, or add the
// icon through a React component.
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

// A registered action whose choice is a message to the owner: it is registered while the Subscription is declared, and
// picking it in the palette sends what `selected` returns (nothing when it returns `undefined`). The hook's `onSelect`
// closure read the latest render, so keep the Model out of it: read what the press needs from a store in `selected`, or
// from the Model in `update`.
//   enabled && Subscription.make('palette-action', commandPaletteSelectionStream({ id, label, icon, shortcut }, () => PickedAction()))
export const commandPaletteSelectionStream = <Msg>(
	action: Omit<CommandPaletteAction, 'onSelect' | 'enabled'>,
	selected: () => Msg | undefined,
): Stream.Stream<Msg> =>
	Stream.callback<Msg>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const token = Symbol(action.id)
				registerOrUpdate(token, {
					...action,
					onSelect: () => {
						const message = selected()
						if (message !== undefined) {
							Queue.offerUnsafe(queue, message)
						}
					},
				})
				return () => unregister(token, action.id)
			}),
			(stop) => Effect.sync(stop),
		),
	)
