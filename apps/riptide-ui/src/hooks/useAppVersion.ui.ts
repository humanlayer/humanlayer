import { Effect, Stream } from 'effect'

import { loadAppVersion, readCachedAppVersion } from './useAppVersion'

// `useAppVersion()` as a Stream of the version: the cached value at once when there is one, else the version once it
// loads (it shares the hook's cache). The Model field starts at `readCachedAppVersion()`, as the hook's state did.
//   Subscription.make('app-version', appVersionStream().pipe(Stream.map((version) => Message.LoadedVersion({ version }))))
// A failed load emits nothing, as the hook left its state at null.
export const appVersionStream = (): Stream.Stream<string | null> => {
	if (readCachedAppVersion()) {
		return Stream.empty
	}
	return Stream.fromEffect(Effect.tryPromise(() => loadAppVersion())).pipe(Stream.catchCause(() => Stream.empty))
}
