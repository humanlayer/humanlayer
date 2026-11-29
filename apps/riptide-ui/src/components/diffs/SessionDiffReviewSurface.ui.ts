import type { View } from '@effect/ui'

import type { SessionDiffReviewSurfaceProps } from './SessionDiffReviewSurface'

// Keeps the prompt outside the swappable center surface so editor state survives review mode.
// Returns two siblings, as the React fragment did: `parent.children(SessionDiffReviewSurface({ mode, conversation, diff, prompt }))`.
export const SessionDiffReviewSurface = <Msg, R = never>(input: {
	readonly mode: SessionDiffReviewSurfaceProps['mode']
	readonly conversation: View.Content<Msg, R>
	readonly diff: View.Content<Msg, R>
	readonly prompt: View.Content<Msg, R>
}): View.Children<Msg, R> => [input.mode === 'diff' ? input.diff : input.conversation, input.prompt]
