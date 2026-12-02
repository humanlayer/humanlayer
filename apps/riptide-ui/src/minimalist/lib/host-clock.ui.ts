import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

/** A host whose last heartbeat is older than this is stale; the daemon beats every 15 s. */
export const STALE_AFTER_MS = 30_000
/** How long after a wake a host that was live before it keeps reading live while fresh rows arrive. */
export const RESUME_GRACE_MS = 20_000

const CHECK_MS = 5_000
const TICK_MS = 15_000
// Timers pause while the machine sleeps; a check this late means it slept.
const SLEPT_AFTER_MS = CHECK_MS + 15_000

export type HostClock = {
	now: number
	/** When synced rows last flowed: the last check before sleep, or when the window hid. 0 before any pause. */
	pausedAt: number
	/** When the window came back from sleep or from hiding. 0 before any pause. */
	resumedAt: number
}

let clock: HostClock = { now: Date.now(), pausedAt: 0, resumedAt: 0 }
let lastCheck = 0
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function publish(next: HostClock) {
	clock = next
	for (const listener of listeners) listener()
}

function resume() {
	const now = Date.now()
	publish({ now, pausedAt: lastCheck, resumedAt: now })
	lastCheck = now
}

function check() {
	// While hidden, sync pauses too; the visibility change marks the pause and the return.
	if (document.visibilityState !== 'visible') return
	const now = Date.now()
	if (now - lastCheck > SLEPT_AFTER_MS) return resume()
	lastCheck = now
	if (now - clock.now >= TICK_MS) publish({ ...clock, now })
}

function onVisibilityChange() {
	if (document.visibilityState === 'visible') resume()
	else lastCheck = Date.now()
}

export function subscribe(listener: () => void) {
	listeners.add(listener)
	if (listeners.size === 1) {
		lastCheck = Date.now()
		clock = { ...clock, now: lastCheck }
		timer = setInterval(check, CHECK_MS)
		document.addEventListener('visibilitychange', onVisibilityChange)
	}
	return () => {
		listeners.delete(listener)
		if (listeners.size > 0) return
		clearInterval(timer)
		document.removeEventListener('visibilitychange', onVisibilityChange)
	}
}

export function readHostClock(): HostClock {
	return clock
}

/**
 * Whether a host reads live. Right after a wake the rows on hand predate the pause, so a host that was
 * beating when sync paused is not called stale for a short grace while fresh rows arrive.
 */
export function hostLiveness(
	status: 'online' | 'offline',
	lastSeen: number,
	clock: HostClock,
): { online: boolean; stale: boolean } {
	const inGrace = clock.now - clock.resumedAt < RESUME_GRACE_MS && clock.pausedAt - lastSeen <= STALE_AFTER_MS
	const stale = !inGrace && clock.now - lastSeen > STALE_AFTER_MS
	return { online: status === 'online' && !stale, stale }
}

export function resetHostClockForTests() {
	clock = { now: Date.now(), pausedAt: 0, resumedAt: 0 }
	lastCheck = 0
}

// `useHostClock()` as a Stream: the clock now, then each 15 s tick and each return from sleep or from hiding.
// The timer and the visibility listener run for as long as any subscriber is declared. Rate a host with
// `hostLiveness(status, lastSeen, clock)` above.
//   Subscription.make('host-clock', hostClockStream().pipe(Stream.map(ChangedClock)))
export const hostClockStream = (): Stream.Stream<HostClock> => storeStream({ subscribe, read: readHostClock })
