import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AccessRequestsSettings } from '@/components/administration/AccessRequestsSettings.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'

// What the admin-only settings routes read of `useBrowserAuth()`.
export const AdminRouteAuth = Schema.Struct({
	isLoading: Schema.Boolean,
	organizationId: Schema.NullOr(Schema.String),
	isAdmin: Schema.Boolean,
})
export type AdminRouteAuth = typeof AdminRouteAuth.Type

type AuthLike = {
	readonly isLoading: boolean
	readonly organizationId?: string | null | undefined
	readonly roles?: ReadonlyArray<string> | null | undefined
}

const adminRouteAuthOf = (auth: AuthLike): AdminRouteAuth => ({
	isLoading: auth.isLoading,
	organizationId: auth.organizationId ?? null,
	isAdmin: auth.roles?.includes('admin') === true,
})

const sameAdminRouteAuth = (left: AdminRouteAuth, right: AdminRouteAuth) =>
	left.isLoading === right.isLoading && left.organizationId === right.organizationId && left.isAdmin === right.isAdmin

// `useBrowserAuth()`'s loading flag, organization and admin role, now and after each change.
export const adminRouteAuthStream = (): Stream.Stream<AdminRouteAuth> =>
	browserAuthStream().pipe(Stream.map(adminRouteAuthOf), Stream.changesWith(sameAdminRouteAuth))

// The auth as it is when the route mounts, before the Subscription has reported.
export const initialAdminRouteAuth = (): AdminRouteAuth =>
	hasBridge(AuthBridge)
		? adminRouteAuthOf(readBridge(AuthBridge))
		: { isLoading: true, organizationId: null, isAdmin: false }

// `<Navigate to="/settings/general" replace />` is rendered once the auth has loaded and there is no admin organization.
export const isAdminRouteDenied = (auth: AdminRouteAuth) =>
	!auth.isLoading && (auth.organizationId === null || !auth.isAdmin)

export const RedirectToGeneralSettings = Command.make('app/settings/RedirectToGeneralSettings', { args: {} }, () =>
	navigate({ to: '/settings/general', replace: true }).pipe(Effect.as(Component.noop)),
)

const AccessRequestsRouteMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: AdminRouteAuth },
})

// Draws nothing while the auth loads, sends a non-admin on to General (replacing the entry), and keys the page on the organization.
export const AccessRequestsRoute = Html.component({
	name: 'AccessRequestsRoute',
	props: Schema.Struct({}),
	model: AdminRouteAuth,
	message: AccessRequestsRouteMessage,
}).make({
	init: ($) => {
		const auth = initialAdminRouteAuth()
		return isAdminRouteDenied(auth) ? $.set(auth).run(RedirectToGeneralSettings.make({})) : $.set(auth)
	},
	update: {
		ChangedAuth: ($, { auth }) =>
			isAdminRouteDenied(auth) && !isAdminRouteDenied($.model)
				? $.evolve(auth).run(RedirectToGeneralSettings.make({}))
				: $.evolve(auth),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			adminRouteAuthStream().pipe(Stream.map((auth) => AccessRequestsRouteMessage.ChangedAuth({ auth }))),
		),
	],
	view: (h, { isLoading, organizationId, isAdmin }) =>
		isLoading || organizationId === null || !isAdmin
			? h.text('')
			: AccessRequestsSettings(h, { key: organizationId, props: {} }),
})
