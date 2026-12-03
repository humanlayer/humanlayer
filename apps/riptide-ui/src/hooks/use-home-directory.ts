import { Effect, Stream } from 'effect'

import { getHomeDirectory } from '@/integrations/desktop/filesystem'
import { isElectron, isTauri } from '@/lib/utils'

// `useHomeDirectory()` as a Stream: the local user's home directory in the desktop app, once resolved. The Model field
// starts at `null`, as the hook's state did, and consumers must tolerate it. In web mode, or when the lookup fails, the
// stream emits nothing and the field stays `null`.
//   Subscription.make('home-directory', homeDirectoryStream().pipe(Stream.map(ChangedHomeDirectory)))
export const homeDirectoryStream = (): Stream.Stream<string> => {
	if (!isElectron() && !isTauri()) {
		return Stream.empty
	}
	return Stream.fromEffect(Effect.tryPromise(() => getHomeDirectory()).pipe(Effect.orElseSucceed(() => null))).pipe(
		Stream.filter((dir): dir is string => dir !== null),
	)
}
