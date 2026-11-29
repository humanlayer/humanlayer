import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'

const ArchivedSettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

const Redirect = Command.make('app/settings/ArchivedSettingsRouteRedirect', { args: {} }, () =>
	navigate({ to: '/archive/tasks', replace: true }).pipe(Effect.as(Component.noop)),
)

// The minimalist layout renders its own archive here; the standard UI keeps the full archive page.
// Draws nothing; the standard UI is sent on to `/archive/tasks` (replacing the entry) once the setting is known.
export const ArchivedSettingsRoute = Html.component({
	name: 'ArchivedSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ArchivedSettingsRouteMessage,
}).make({
	init: () => ({}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => (minimalist ? $.model : $.run(Redirect.make({}))),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => ArchivedSettingsRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h) => h.text(''),
})
