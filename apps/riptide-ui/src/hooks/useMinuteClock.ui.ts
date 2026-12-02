import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

const MINUTE_MS = 60_000
const listeners = new Set<() => void>()
let currentTime = Date.now()
let timer: ReturnType<typeof setInterval> | undefined

const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener)
	if (listeners.size === 1) {
		currentTime = Date.now()
		timer = setInterval(() => {
			currentTime = Date.now()
			for (const notify of listeners) notify()
		}, MINUTE_MS)
	}
	return () => {
		listeners.delete(listener)
		if (listeners.size === 0) clearInterval(timer)
	}
}

// `useMinuteClock()` as a Stream of epoch milliseconds: the value now, then once a minute. All readers share one
// listener set and timer.
//   Subscription.make('minute-clock', minuteClockStream().pipe(Stream.map((now) => Message.Ticked({ now }))))
export const minuteClockStream = (): Stream.Stream<number> =>
	storeStream({
		subscribe,
		read: () => currentTime,
	})
