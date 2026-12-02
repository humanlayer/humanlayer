import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'
import { createStore } from 'zustand/vanilla'

type BooleanUpdate = boolean | ((previous: boolean) => boolean)

export interface SessionUiState {
	modelSelectorOpen: boolean
	isTerminalOpen: boolean
	setModelSelectorOpen: (open: BooleanUpdate) => void
	setIsTerminalOpen: (open: BooleanUpdate) => void
	toggleTaskTerminal: () => void
}

/** Transient UI only: no persistence, session registry, editor callbacks or live-query snapshots. */
export function createSessionUiStore() {
	return createStore<SessionUiState>()((set) => ({
		modelSelectorOpen: false,
		// Avoid xterm initialization until explicitly opened, including on return navigation.
		isTerminalOpen: false,
		setModelSelectorOpen: (update) =>
			set((state) => {
				const open = typeof update === 'function' ? update(state.modelSelectorOpen) : update
				return open === state.modelSelectorOpen ? state : { modelSelectorOpen: open }
			}),
		setIsTerminalOpen: (update) =>
			set((state) => {
				const open = typeof update === 'function' ? update(state.isTerminalOpen) : update
				return open === state.isTerminalOpen ? state : { isTerminalOpen: open }
			}),
		toggleTaskTerminal: () => set((state) => ({ isTerminalOpen: !state.isTerminalOpen })),
	}))
}

export type SessionUiStore = ReturnType<typeof createSessionUiStore>

// The store `SessionUiStoreProvider` creates has no bridge key: the caller reads `useSessionUiStoreApi()` and passes it in as a prop with this Schema.
export const SessionUiStoreSchema = opaque<SessionUiStore>()

// `useSessionUiStore(selector)`: pipe into a Subscription. Select a primitive. Actions: `store.getState().setIsTerminalOpen(...)` in a Command.
export const sessionUiStream = <A>(store: SessionUiStore, select: (state: SessionUiState) => A): Stream.Stream<A> =>
	zustandStream(store, select)
