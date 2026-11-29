import { Clock, Stream } from 'effect'

import { CLOCK_TICK_MS } from './host-stats'

// `useHostStatsClock` as a Stream for a Subscription: the time now, then again every heartbeat interval, so a sample that stops arriving turns stale on screen.
// Use `Subscription.make('host-stats-clock', hostStatsClockStream().pipe(Stream.map(toMessage)))`.
export const hostStatsClockStream = (): Stream.Stream<number> =>
	Stream.tick(CLOCK_TICK_MS).pipe(Stream.mapEffect(() => Clock.currentTimeMillis))
