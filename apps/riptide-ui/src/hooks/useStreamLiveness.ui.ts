import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import { logger } from '@/lib/logger'
import { probeStream, type StreamProbeResult } from '@/lib/stream-liveness-probe'

export interface WatchableStream {
	readonly offset: string
	readonly stream: { readonly url: string }
}

// A stream only dies when `durable-streams` restarts, and `HEAD` does not extend its idle TTL.
export const STREAM_LIVENESS_INTERVAL_MS = 30_000

// The oRPC client raises `code: 'NOT_FOUND'`; the durable-stream client raises a `FetchError` with
// `status: 404` and no `code`.
export const isNotFoundError = (error: unknown): boolean => {
	if (error === null || typeof error !== 'object') return false
	if ('code' in error && error.code === 'NOT_FOUND') return true
	return 'status' in error && error.status === 404
}

export interface UseStreamLivenessInput {
	db: WatchableStream | null
	getAccessToken: () => Promise<string | null>
	// Before the first successful read, every not-yet-created stream would look dead.
	enabled: boolean
	// Captured when the watch starts.
	onStreamLost: () => void
	intervalMs?: number
}

export interface StreamWatch {
	subscribe: (onChange: () => void) => () => void
	getStaleSince: () => number | null
}

export const IDLE_WATCH: StreamWatch = { subscribe: () => () => {}, getStaleSince: () => null }

// When a stream is deleted or its server restarts, the `StreamDB` consumer dies silently:
// `preload()` has already resolved and the 404 reaches only `console`.
export function createStreamWatch(
	db: WatchableStream,
	getAccessToken: () => Promise<string | null>,
	onStreamLost: () => void,
	intervalMs: number,
): StreamWatch {
	const url = db.stream.url
	const listeners = new Set<() => void>()
	let timer: ReturnType<typeof setInterval> | null = null
	let staleSince: number | null = null
	let lastOffset = db.offset
	let lastConfirmedAt = Date.now()
	let reportedLost = false
	let probing = false

	const publish = (next: number | null) => {
		if (next === staleSince) return
		staleSince = next
		for (const listener of listeners) listener()
	}

	const markCurrent = () => {
		lastConfirmedAt = Date.now()
		publish(null)
	}

	const applyProbeResult = (result: StreamProbeResult) => {
		if (result.outcome === 'gone') {
			if (reportedLost) return
			reportedLost = true
			logger.warn('[stream-liveness] stream is gone, rebuilding', { url })
			onStreamLost()
			return
		}

		if (result.outcome === 'unreachable') {
			if (result.reason === 'network') {
				logger.warn('[stream-liveness] probe could not reach the stream', { url, error: result.error })
			} else {
				logger.warn('[stream-liveness] probe was refused', { url, status: result.status })
			}
			publish(lastConfirmedAt)
			return
		}

		markCurrent()
	}

	const probe = async () => {
		if (db.offset !== lastOffset) {
			lastOffset = db.offset
			markCurrent()
			return
		}
		const result = await probeStream(url, getAccessToken)
		if (timer !== null) applyProbeResult(result)
	}

	const tick = () => {
		if (probing) return
		probing = true
		void probe().finally(() => {
			probing = false
		})
	}

	return {
		getStaleSince: () => staleSince,
		subscribe: (onChange) => {
			listeners.add(onChange)
			timer ??= setInterval(tick, intervalMs)
			return () => {
				listeners.delete(onChange)
				if (listeners.size === 0 && timer !== null) {
					clearInterval(timer)
					timer = null
				}
			}
		},
	}
}

// `useStreamLiveness` as a Stream of `staleSince` (the hook's `StreamLiveness.staleSince`): null while the stream
// is current, the time it was last confirmed once probes cannot confirm it. The watchdog runs for as long as the
// Subscription does, so declare it only while `enabled` (the hook's flag) and key it on primitives:
//   Subscription.make('streamLiveness', [url], () =>
//     streamLivenessStream({ db, getAccessToken, onStreamLost }).pipe(Stream.map((staleSince) => Message.ChangedStaleSince({ staleSince }))))
// The Subscription captures `db`, `getAccessToken` and `onStreamLost` when it starts (the hook restarted the watch
// when they changed): `db` is read live for its offset, so key on `db.stream.url` and re-key when the db is rebuilt.
export const streamLivenessStream = ({
	db,
	getAccessToken,
	enabled = true,
	onStreamLost,
	intervalMs = STREAM_LIVENESS_INTERVAL_MS,
}: Omit<UseStreamLivenessInput, 'enabled'> & { enabled?: boolean }): Stream.Stream<number | null> => {
	const watch = enabled && db ? createStreamWatch(db, getAccessToken, onStreamLost, intervalMs) : IDLE_WATCH
	return storeStream({ subscribe: watch.subscribe, read: watch.getStaleSince })
}
