import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'

const GitSettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

const Redirect = Command.make('app/settings/GitSettingsRouteRedirect', { args: {} }, () =>
	navigate({ to: '/settings/general', replace: true }).pipe(Effect.as(Component.noop)),
)

// Git preferences only shape the minimalist layout's Commit and Open PR buttons.
// Draws nothing; the standard UI is sent on to `/settings/general` (replacing the entry) once the setting is known.
export const GitSettingsRoute = Html.component({
	name: 'GitSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: GitSettingsRouteMessage,
}).make({
	init: () => ({}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => (minimalist ? $.model : $.run(Redirect.make({}))),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => GitSettingsRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h) => h.text(''),
})
