import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'

// `useIsSyncing()` as a Stream of its boolean: true while any collection is loading. It restarts when the sync
// context changes and reads false while there is none.
//   Subscription.make('isSyncing', isSyncingStream().pipe(Stream.map((isSyncing) => Message.ChangedSyncing({ isSyncing }))))
export const isSyncingStream = (): Stream.Stream<boolean> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((collections) => {
			if (collections === null) {
				return Stream.make(false)
			}
			return storeStream({
				subscribe: (changed) => {
					const cleanups = Object.values(collections).map((c) => c.on('status:change', changed))
					return () => {
						for (const off of cleanups) {
							off()
						}
					}
				},
				read: () =>
					Object.values(collections).some((c) => {
						try {
							return c.status === 'loading'
						} catch {
							return false
						}
					}),
			})
		}),
	)
