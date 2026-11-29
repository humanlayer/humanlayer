import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import { type GitPrefs, readGitPrefs, subscribe } from './git-prefs'

// `useGitPrefs()` as a Stream: the prefs now, then after each `setGitPrefs` or change from another tab.
// Write with `setGitPrefs(patch)` from `./git-prefs` inside a Command's `Effect.sync`.
//   Subscription.make('git-prefs', gitPrefsStream().pipe(Stream.map(ChangedGitPrefs)))
export const gitPrefsStream = (): Stream.Stream<GitPrefs> => storeStream({ subscribe, read: readGitPrefs })
