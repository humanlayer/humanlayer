import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import {
	createStreamWatch,
	IDLE_WATCH,
	STREAM_LIVENESS_INTERVAL_MS,
	type UseStreamLivenessInput,
} from './useStreamLiveness'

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
