import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { hasBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Schema, Stream } from 'effect'

import { SharedArtifactRoute } from '@/components/shared-artifact/SharedArtifactRoute.ui'
import { RouterBridge } from '@/effect-ui/bridge-keys'
import { pathParamStream, readRouter, searchParamStream } from '@/effect-ui/router.ui'

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const SharedArtifactPageMessage = UiSchema.TaggedEnum({
	ChangedArtifactId: { artifactId: Schema.optional(Schema.String) },
	ChangedShareKey: { shareKey: Schema.optional(Schema.String) },
})

// The first render reads the router as `Route.useParams()` and `Route.useSearch()` did.
const initialRouteState = () => {
	if (!hasBridge(RouterBridge)) {
		return { artifactId: undefined, shareKey: undefined }
	}
	const state = readRouter().state
	const params: Readonly<Record<string, unknown>> = state.matches.at(-1)?.params ?? {}
	const search: Readonly<Record<string, unknown>> = state.location.search
	return { artifactId: stringOrUndefined(params.artifactId), shareKey: stringOrUndefined(search.key) }
}

/**
 * The page of `/shared/artifacts/$artifactId`: the shared artifact route for the path's artifact id and the `key` search
 * param. Draw it as `SharedArtifactPage(h, { props: {} })` where the router bridge is published.
 */
export const SharedArtifactPage = Html.component({
	name: 'SharedArtifactPage',
	model: Schema.Struct({
		artifactId: Schema.optional(Schema.String),
		shareKey: Schema.optional(Schema.String),
	}),
	message: SharedArtifactPageMessage,
	restore: false,
}).make({
	init: initialRouteState,
	update: {
		ChangedArtifactId: ($, { artifactId }) => $.evolve({ artifactId }),
		ChangedShareKey: ($, { shareKey }) => $.evolve({ shareKey }),
	},
	subscriptions: () => [
		Subscription.make(
			'artifact-id',
			pathParamStream('artifactId').pipe(
				Stream.map((artifactId) => SharedArtifactPageMessage.ChangedArtifactId({ artifactId })),
			),
		),
		Subscription.make(
			'share-key',
			searchParamStream('key').pipe(
				Stream.map((key) => SharedArtifactPageMessage.ChangedShareKey({ shareKey: stringOrUndefined(key) })),
			),
		),
	],
	view: (h, model) =>
		model.artifactId === undefined
			? h.text('')
			: SharedArtifactRoute(h, { props: { artifactId: model.artifactId, shareKey: model.shareKey } }),
})
