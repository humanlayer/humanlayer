import { Stream } from 'effect'

import { storeStream } from '../../effect-ui/store'
import type { CommentVisibility } from './comment-visibility'
import { readCommentVisibilityPreference, subscribe } from './comment-visibility-preference'

// The rail's completion filter for `artifactId`, now and after each change. Declare it in a Subscription keyed on the id: `Subscription.make('commentVisibility', [artifactId], (id) => commentVisibilityPreferenceStream(id).pipe(Stream.map(toMessage)))`. Write with `writeCommentVisibilityPreference(artifactId, next)` inside a Command's `Effect.sync`.
export const commentVisibilityPreferenceStream = (artifactId: string): Stream.Stream<CommentVisibility> =>
  storeStream({ subscribe, read: () => readCommentVisibilityPreference(artifactId) })
