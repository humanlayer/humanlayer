import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { useUnreadStore } from '@/hooks/stores/unreadStore'

import { activeSessionsStream } from './useActiveSessions.ui'
import { deriveUnreadTaskIds } from './useUnreadTaskIds'

// `useUnreadTaskIds()` as a Stream of its value: the task ids with at least one unread owned session. The Model field holds
// `opaque<Set<string>>()` (initial `new Set()`):
//   Subscription.make('unread-task-ids', unreadTaskIdsStream().pipe(Stream.map((taskIds) => Message.ChangedUnreadTaskIds({ taskIds }))))
export const unreadTaskIdsStream = (): Stream.Stream<Set<string>> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
		Stream.switchMap((userId) =>
			Stream.zipLatest(
				activeSessionsStream(userId),
				zustandStream(useUnreadStore, (state) => state.unreadSessionIds),
			),
		),
		Stream.map(([activeSessions, unreadSessionIds]) => deriveUnreadTaskIds(activeSessions, unreadSessionIds)),
	)
