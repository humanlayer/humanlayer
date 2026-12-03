import type { View } from '@effect/ui'

export const TaskMainDiffReviewSurface = <Msg, R = never>(input: {
	readonly active: boolean
	readonly overview: View.Content<Msg, R>
	readonly review: View.Content<Msg, R>
}): View.Content<Msg, R> => (input.active ? input.review : input.overview)
