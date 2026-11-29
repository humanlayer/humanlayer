import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { UsersSettings } from '@/components/administration/UsersSettings.ui'
import { navigate, searchParamStream } from '@/effect-ui/router.ui'

import {
	AdminRouteAuth,
	adminRouteAuthStream,
	initialAdminRouteAuth,
	isAdminRouteDenied,
	RedirectToGeneralSettings,
} from './access-requests.ui'

const UsersSettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: AdminRouteAuth },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	RequestedSelectedUserSettings: { userId: Schema.NullOr(Schema.String) },
})

// `validateSearch` leaves `userId` a string or undefined.
const userIdOf = (value: unknown) => (typeof value === 'string' ? value : null)

// `navigate({ to: '/settings/users', search: nextUserId ? { userId: nextUserId } : {}, replace: true })`.
const SelectUser = Command.make(
	'app/settings/SelectSettingsUser',
	{ args: { userId: Schema.NullOr(Schema.String) } },
	({ userId }) =>
		navigate({ to: '/settings/users', search: userId ? { userId } : {}, replace: true }).pipe(
			Effect.as(Component.noop),
		),
)

// Draws nothing while the auth loads, sends a non-admin on to General (replacing the entry), and keys the page on the organization.
// The selected member is the `userId` search param, which the page rewrites (replacing the entry) when the selection changes.
export const UsersSettingsRoute = Html.component({
	name: 'UsersSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		organizationId: Schema.NullOr(Schema.String),
		isAdmin: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
	}),
	message: UsersSettingsRouteMessage,
}).make({
	init: ($) => {
		const auth = initialAdminRouteAuth()
		const model = { ...auth, userId: null }
		return isAdminRouteDenied(auth) ? $.set(model).run(RedirectToGeneralSettings.make({})) : $.set(model)
	},
	update: {
		ChangedAuth: ($, { auth }) =>
			isAdminRouteDenied(auth) && !isAdminRouteDenied($.model)
				? $.evolve(auth).run(RedirectToGeneralSettings.make({}))
				: $.evolve(auth),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		RequestedSelectedUserSettings: ($, { userId }) => $.run(SelectUser.make({ userId })),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			adminRouteAuthStream().pipe(Stream.map((auth) => UsersSettingsRouteMessage.ChangedAuth({ auth }))),
		),
		Subscription.make(
			'user-id',
			searchParamStream('userId').pipe(
				Stream.map((value) => UsersSettingsRouteMessage.ChangedUserId({ userId: userIdOf(value) })),
			),
		),
	],
	view: (h, { isLoading, organizationId, isAdmin, userId }) =>
		isLoading || organizationId === null || !isAdmin
			? h.text('')
			: UsersSettings(h, {
					key: organizationId,
					props: { selectedUserId: userId ?? undefined },
					onEmit: {
						RequestedSelectedUser: ({ userId: nextUserId }) =>
							UsersSettingsRouteMessage.RequestedSelectedUserSettings({ userId: nextUserId }),
					},
				}),
})
