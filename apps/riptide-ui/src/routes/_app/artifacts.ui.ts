import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { ArtifactsPage } from '@/minimalist/components/ArtifactsPage.ui'

export const ArtifactsRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

export const RedirectToHome = Command.make('app/artifacts/RedirectToHome', { args: {} }, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

// The artifact list exists only in the minimalist interface; the standard one is sent home. Draw it under a `UiProvider`.
export const ArtifactsRoute = Html.component({
	name: 'ArtifactsRoute',
	props: Schema.Struct({}),
	// `null` until the layout setting is known, so the standard layout does not flash the list.
	model: Schema.Struct({ minimalist: Schema.NullOr(Schema.Boolean) }),
	message: ArtifactsRouteMessage,
}).make({
	init: () => ({ minimalist: null }),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) =>
			!minimalist && $.model.minimalist !== false
				? $.evolve({ minimalist }).run(RedirectToHome.make({}))
				: $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => ArtifactsRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) => (minimalist === true ? ArtifactsPage(h, { props: {} }) : h.text('')),
})
