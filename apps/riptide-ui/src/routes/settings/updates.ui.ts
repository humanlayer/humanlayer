import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { UpdatesSettingsSection } from '@/components/settings/UpdatesSettingsSection.ui'
import { navigate, searchParamStream } from '@/effect-ui/router.ui'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'

export const UpdatesSettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedUpdateCheckSearch: { requested: Schema.Boolean },
})

// Drops the param so a reload or Back doesn't check again.
export const ConsumeUpdateCheckSearch = Command.make('app/settings/ConsumeUpdateCheckSearch', { args: {} }, () =>
	navigate({
		to: '.',
		search: (previous) => {
			// SAFETY: the router parses search params into an object.
			const { updateCheck: _consumed, ...rest } = previous as Record<string, unknown>
			return rest
		},
		replace: true,
	}).pipe(Effect.as(Component.noop)),
)

/**
 * The updates settings page. `?updateCheck=true` (from the "Check for updates" command) checks once on arrival, then the
 * param is dropped. Both interfaces render this route, so the check request is consumed here once for each. Draw it under
 * the `UpdateProvider`: `UpdatesSettingsRoute(h, { props: {} })`.
 */
export const UpdatesSettingsRoute = Html.component({
	name: 'UpdatesSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UpdatesSettingsRouteMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ChangedUpdateCheckSearch: ($, { requested }) =>
			requested
				? $.send(UpdateProvider, UpdateProviderMessage.RequestedCheckNow()).run(
						ConsumeUpdateCheckSearch.make({}),
					)
				: $.model,
	},
	subscriptions: () => [
		Subscription.make(
			'update-check-search',
			searchParamStream('updateCheck').pipe(
				Stream.map((value) =>
					UpdatesSettingsRouteMessage.ChangedUpdateCheckSearch({
						requested: value === true || value === 'true',
					}),
				),
			),
		),
	],
	view: (h) => UpdatesSettingsSection(h, { props: {} }),
})
