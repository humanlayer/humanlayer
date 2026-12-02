import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Effect, Schema } from 'effect'

import { readRouter } from '@/effect-ui/router.ui'
import { sharedArtifactAppUrl } from '@/lib/shared-artifact-links'

// `Route.useParams().artifactId` and `Route.useSearch().key`, read once: the React effect captured them on mount.
const targetOf = () => {
	const match = readRouter().state.matches.at(-1)
	// SAFETY: this route's only path param is `artifactId`, and `validateSearch` types `key` as an optional string.
	const params = match?.params as Readonly<Record<string, string>> | undefined
	// SAFETY: as above, `validateSearch` guarantees the shape of the search.
	const search = match?.search as Readonly<Record<string, string | undefined>> | undefined
	return { artifactId: params?.artifactId ?? '', key: search?.key }
}

const RedirectToApp = Command.make(
	'cloud/shared/RedirectToApp',
	{ args: { artifactId: Schema.String, key: Schema.UndefinedOr(Schema.String) } },
	({ artifactId, key }) =>
		Effect.sync(() => {
			window.location.replace(sharedArtifactAppUrl(artifactId, key))
		}).pipe(Effect.as(Component.noop)),
)

// The legacy `/shared/artifacts/$artifactId` page: sends the browser to the same artifact on the app origin.
export const SharedArtifactsArtifactIdRoute = Html.component({
	name: 'SharedArtifactsArtifactIdRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: ($) => {
		const { artifactId, key } = targetOf()
		return $.set({}).run(RedirectToApp.make({ artifactId, key }))
	},
	update: {},
	view: (h) =>
		h.div
			.class('flex min-h-dvh items-center justify-center bg-background text-foreground')
			.children(
				h.div
					.class('flex items-center gap-3 text-sm text-muted-foreground')
					.children(
						SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8' }),
						h.span.children('Opening shared artifact…'),
					),
			),
})
