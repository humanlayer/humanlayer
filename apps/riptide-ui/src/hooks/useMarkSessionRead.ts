import { Effect } from 'effect'

import { useUnreadStore } from '@/hooks/stores/unreadStore'

// `useMarkSessionRead(sessionId)` as a Command body: run it in `init` and again whenever the session id changes
// (the route stays mounted across sidebar navigation, so key the re-run on the id, not on mount).
export const markSessionRead = (sessionId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useUnreadStore.getState().markRead(sessionId)
	})
