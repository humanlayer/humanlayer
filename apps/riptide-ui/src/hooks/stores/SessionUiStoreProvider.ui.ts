import { createSessionUiStore } from './sessionUiStore.ui'

// `<SessionUiStoreProvider>`: one store per session view, created once and mounted inside the session key. The owner
// of the session view's Model holds it as `store: SessionUiStoreSchema` (sessionUiStore.ui.ts), from
// `init: () => ({ store: makeSessionUiStore() })`, re-keyed per session, and reads it with `sessionUiStream(store, ...)`.
// Children that were React consumers of `useSessionUiStoreApi()` take the store as a prop.
export const makeSessionUiStore = () => createSessionUiStore()
