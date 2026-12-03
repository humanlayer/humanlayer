import { Clock, Duration, Effect, Stream } from 'effect'

const CLOCK_TICK_INTERVAL_MILLIS = 1_000

export function getMultiplayerPromptingClockDelay(expiresAt: bigint | null | undefined, nowMillis: number): number {
	if (expiresAt == null) return CLOCK_TICK_INTERVAL_MILLIS
	const remainingUntilExpiry = Number(expiresAt) - nowMillis
	return remainingUntilExpiry > 0
		? Math.min(CLOCK_TICK_INTERVAL_MILLIS, remainingUntilExpiry)
		: CLOCK_TICK_INTERVAL_MILLIS
}

export function formatMultiplayerPromptingCountdown(expiresAt: bigint | null, nowMillis: number): string {
	if (expiresAt === null) return 'No limit'
	const remaining = Math.max(0, Number(expiresAt) - nowMillis)
	if (remaining < 60_000) return `${Math.ceil(remaining / 1_000)}s`
	if (remaining < 3_600_000) return `${Math.ceil(remaining / 60_000)}m`
	if (remaining < 86_400_000) return `${Math.ceil(remaining / 3_600_000)}h`
	return `${Math.ceil(remaining / 86_400_000)}d`
}

export function isMultiplayerPromptingActive(
	userIds: string[],
	startedAt: bigint | null,
	expiresAt: bigint | null,
	nowMillis: number,
): boolean {
	return (
		userIds.length > 0 &&
		startedAt !== null &&
		startedAt <= BigInt(nowMillis) &&
		(expiresAt === null || expiresAt > BigInt(nowMillis))
	)
}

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
