import { Clock, Duration, Effect, Stream } from 'effect'

import { getMultiplayerPromptingClockDelay } from './useMultiplayerPromptingNow'

// `useMultiplayerPromptingNow(expiresAt)` as a Stream of epoch milliseconds: the time now, then again after
// `getMultiplayerPromptingClockDelay` (every second, or sooner when the window ends before the next second). Key the
// Subscription on the `expiresAt` string, as the hook keyed its query (`'unlimited'` for none), and rebuild the bigint:
//   Subscription.make('prompting-now', [expiresAt?.toString() ?? null], ([key]) =>
//     multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(Stream.map((now) => Message.Ticked({ now }))))
// For `init`, `Date.now()` is the hook's `initialData`.
export const multiplayerPromptingNowStream = (expiresAt?: bigint | null): Stream.Stream<number> =>
	Stream.unfold<number | null, number, never, never>(null, (previous) =>
		Effect.gen(function* () {
			if (previous !== null) {
				yield* Effect.sleep(Duration.millis(getMultiplayerPromptingClockDelay(expiresAt, previous)))
			}
			const now = yield* Clock.currentTimeMillis
			return [now, now] as const
		}),
	)
