import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { currentTime, subscribe } from './useMinuteClock'

// `useMinuteClock()` as a Stream of epoch milliseconds: the value now, then once a minute. It shares the hook's
// listener set and timer, so ported and React readers tick together.
//   Subscription.make('minute-clock', minuteClockStream().pipe(Stream.map((now) => Message.Ticked({ now }))))
export const minuteClockStream = (): Stream.Stream<number> =>
	storeStream({
		subscribe,
		read: () => currentTime,
	})
