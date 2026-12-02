import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Stream } from 'effect'

import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { SESSION_SIDEBAR_STATE_KEY_PREFIX } from '@/lib/preferences'

export interface SessionSidebarState {
	currentTab: SidebarTab
	currentArtifactId: string | null
}

export const DEFAULT_SESSION_SIDEBAR_STATE: SessionSidebarState = {
	currentTab: 'minimap',
	currentArtifactId: null,
}

const keyOf = (sessionId: string) => `${SESSION_SIDEBAR_STATE_KEY_PREFIX}${sessionId}`

const parseStored = (raw: string | null): SessionSidebarState | undefined => {
	if (raw === null) {
		return undefined
	}
	try {
		// SAFETY: only `writeSessionSidebarState` writes this key, with a SessionSidebarState.
		return JSON.parse(raw) as SessionSidebarState
	} catch {
		return undefined
	}
}

// `useSessionSidebarState(sessionId)`'s stored value as a Stream: `undefined` until something was stored. It follows
// every write, from here or from the React hook (both dispatch the same `storage` event). Keep it in the Model:
//   Subscription.make('session-sidebar-state', [sessionId], ([id]) => sessionSidebarStoredStateStream(id).pipe(Stream.map(Changed)))
export const sessionSidebarStoredStateStream = (sessionId: string): Stream.Stream<SessionSidebarState | undefined> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => window.sessionStorage.getItem(keyOf(sessionId)),
	}).pipe(Stream.map(parseStored))

// The hook's `state` and `hasStoredState`, from the stored value.
export const sessionSidebarStateOf = (stored: SessionSidebarState | undefined) => ({
	state: stored ?? DEFAULT_SESSION_SIDEBAR_STATE,
	hasStoredState: stored !== undefined,
})

class SidebarStateWriteError extends Data.TaggedError('SidebarStateWriteError')<{ readonly cause: unknown }> {}

// The hook's `setState`: `undefined` removes the key. Dispatches the `storage` event the hook did, so every reader updates.
export const writeSessionSidebarState = (
	sessionId: string,
	next: SessionSidebarState | undefined,
): Effect.Effect<void> =>
	Effect.try({
		try: () => {
			const key = keyOf(sessionId)
			const newValue = next === undefined ? null : JSON.stringify(next)
			if (newValue === null) {
				window.sessionStorage.removeItem(key)
			} else {
				window.sessionStorage.setItem(key, newValue)
			}
			window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
		},
		catch: (cause) => new SidebarStateWriteError({ cause }),
	}).pipe(Effect.catch((error) => Effect.logWarning(error)))

// `setCurrentTab` / `setCurrentArtifactId`: write the resolved state with one field changed.
export const setSessionSidebarTab = (
	sessionId: string,
	state: SessionSidebarState,
	currentTab: SidebarTab,
): Effect.Effect<void> => writeSessionSidebarState(sessionId, { ...state, currentTab })

export const setSessionSidebarArtifactId = (
	sessionId: string,
	state: SessionSidebarState,
	currentArtifactId: string | null,
): Effect.Effect<void> => writeSessionSidebarState(sessionId, { ...state, currentArtifactId })
