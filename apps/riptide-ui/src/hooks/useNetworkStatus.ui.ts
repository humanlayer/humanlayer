import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { getSnapshot, type NetworkStatus, subscribe } from './useNetworkStatus'

// `useNetworkStatus()` as a Stream: 'online' or 'offline' now, then after each window `online` / `offline` event.
//   Subscription.make('network', networkStatusStream().pipe(Stream.map((status) => Message.ChangedNetwork({ status }))))
export const networkStatusStream = (): Stream.Stream<NetworkStatus> =>
	storeStream({
		subscribe,
		read: getSnapshot,
	})

// The value for `init`, as `useSyncExternalStore` read it on the first render.
export const readNetworkStatus = (): NetworkStatus => getSnapshot()
