import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import { type HostClock, readHostClock, subscribe } from './host-clock'

// `useHostClock()` as a Stream: the clock now, then each 15 s tick and each return from sleep or from hiding.
// The timer and the visibility listener run for as long as any subscriber is declared. Rate a host with
// `hostLiveness(status, lastSeen, clock)` from `./host-clock`.
//   Subscription.make('host-clock', hostClockStream().pipe(Stream.map(ChangedClock)))
export const hostClockStream = (): Stream.Stream<HostClock> => storeStream({ subscribe, read: readHostClock })
