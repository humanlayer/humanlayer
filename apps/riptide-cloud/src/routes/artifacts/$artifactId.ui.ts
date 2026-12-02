import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { ArtifactOrRequest } from '@/components/ArtifactOrRequest.ui'
import { pathParamStream, readRouter } from '@/effect-ui/router.ui'

const ArtifactIdRouteMessage = UiSchema.TaggedEnum({
	ChangedArtifactId: { artifactId: Schema.String },
})

const artifactIdOf = (value: unknown) => (typeof value === 'string' ? value : '')

// The route's page (`ArtifactDetailRoute`): the artifact or the request-access flow for the `$artifactId` path param.
// Draw it as `ArtifactsArtifactIdRoute(h, { props: {} })`.
export const ArtifactsArtifactIdRoute = Html.component({
	name: 'ArtifactsArtifactIdRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ artifactId: Schema.String }),
	message: ArtifactIdRouteMessage,
	restore: false,
}).make({
	init: () => ({
		artifactId: artifactIdOf(
			// SAFETY: route params are a string-keyed record; every value is narrowed by artifactIdOf.
			(readRouter().state.matches.at(-1)?.params as Record<string, unknown> | undefined)?.artifactId,
		),
	}),
	update: {
		ChangedArtifactId: ($, { artifactId }) => $.evolve({ artifactId }),
	},
	subscriptions: () => [
		Subscription.make(
			'artifact-id',
			pathParamStream('artifactId').pipe(
				Stream.filter((artifactId): artifactId is string => typeof artifactId === 'string'),
				Stream.map((artifactId) => ArtifactIdRouteMessage.ChangedArtifactId({ artifactId })),
			),
		),
	],
	view: (h, model) => ArtifactOrRequest(h, { key: 'artifact', props: { artifactId: model.artifactId } }),
})
