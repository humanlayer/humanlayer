import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { createSessionUiStore } from './sessionUiStore'

export type SessionUiStore = ReturnType<typeof createSessionUiStore>
export type SessionUiState = ReturnType<SessionUiStore['getState']>

// The store `SessionUiStoreProvider` creates has no bridge key: the adapter reads `useSessionUiStoreApi()` and passes it in as a prop with this Schema.
export const SessionUiStoreSchema = opaque<SessionUiStore>()

// `useSessionUiStore(selector)`: pipe into a Subscription. Select a primitive. Actions: `store.getState().setIsTerminalOpen(...)` in a Command.
export const sessionUiStream = <A>(store: SessionUiStore, select: (state: SessionUiState) => A): Stream.Stream<A> =>
	zustandStream(store, select)
