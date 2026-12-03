import { Effect, Stream } from 'effect'

import { getAppVersion } from '@/integrations/desktop/app-version'

let cachedVersion: string | null = null

export function readCachedAppVersion(): string | null {
	return cachedVersion
}

export function loadAppVersion(): Promise<string | null> {
	return getAppVersion().then((value) => {
		cachedVersion = value
		return value
	})
}

// `useAppVersion()` as a Stream of the version: the cached value at once when there is one, else the version once it
// loads (it shares the module's cache). The Model field starts at `readCachedAppVersion()`, as the hook's state did.
//   Subscription.make('app-version', appVersionStream().pipe(Stream.map((version) => Message.LoadedVersion({ version }))))
// A failed load emits nothing, as the hook left its state at null.
export const appVersionStream = (): Stream.Stream<string | null> => {
	if (readCachedAppVersion()) {
		return Stream.empty
	}
	return Stream.fromEffect(Effect.tryPromise(() => loadAppVersion())).pipe(Stream.catchCause(() => Stream.empty))
}
