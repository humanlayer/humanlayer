import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

export type NetworkStatus = 'online' | 'offline'

function subscribe(callback: () => void) {
	window.addEventListener('online', callback)
	window.addEventListener('offline', callback)
	return () => {
		window.removeEventListener('online', callback)
		window.removeEventListener('offline', callback)
	}
}

function getSnapshot(): NetworkStatus {
	return window.navigator.onLine ? 'online' : 'offline'
}

// `useNetworkStatus()` as a Stream: 'online' or 'offline' now, then after each window `online` / `offline` event.
//   Subscription.make('network', networkStatusStream().pipe(Stream.map((status) => Message.ChangedNetwork({ status }))))
export const networkStatusStream = (): Stream.Stream<NetworkStatus> =>
	storeStream({
		subscribe,
		read: getSnapshot,
	})

// The value for `init`, as `useSyncExternalStore` read it on the first render.
export const readNetworkStatus = (): NetworkStatus => getSnapshot()
