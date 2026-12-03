import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import { createClient, getClaims, LoginRequiredError, type OnRefreshResponse } from '@workos-inc/authkit-js'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Option, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ApiProvider } from '@/api/client.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { env } from '@/env'
import { isPublicRoute } from '@/lib/auth-routing'
import { captureAuthReturnToState, consumeAuthReturnTo, storeAuthReturnTo } from '@/utils/auth-route-state'
import { logger } from '@/utils/logger'

type Auth = ReturnType<typeof useAuth>

// -- AuthEnforcer --------------------------------------------------------------------------------------------------------

// Set Sentry user context. Also persists selected organization to localStorage.
const IdentifyUser = Command.make('cloud/auth/IdentifyUser', { args: { auth: opaque<Auth>() } }, ({ auth }) =>
	Effect.sync(() => {
		const { user, organizationId, role, roles } = auth
		if (user && organizationId) {
			// Note: Fields subject to allowlist filtering in scrubSensitiveData()
			Sentry.setUser({
				id: user.id,
				email: user.email,
				organizationId: organizationId,
				role: role,
				roles: roles,
			})
			Sentry.setContext('organization', {
				id: organizationId,
			})
			localStorage.setItem('lastSelectedOrganization', organizationId)
		} else if (!user) {
			Sentry.setUser(null)
		}
	}).pipe(Effect.as(Component.noop)),
)

const Location = Schema.Struct({ pathname: Schema.String, search: opaque<unknown>(), hash: Schema.String })
type Location = typeof Location.Type

// The redirect for unauthenticated users, and for a user with no organization.
const EnforceAuth = Command.make(
	'cloud/auth/EnforceAuth',
	{ args: { auth: opaque<Auth>(), location: Location } },
	({ auth, location }) =>
		Effect.suspend(() => {
			const { isLoading, user, organizationId } = auth
			const { pathname, search, hash } = location
			if (isLoading) {
				return Effect.void
			}

			if (isPublicRoute(pathname)) {
				return Effect.void
			}

			// Don't redirect during OAuth callback processing
			const searchParams = new URLSearchParams(window.location.search)
			if (searchParams.has('code') || searchParams.has('state') || searchParams.has('error')) {
				return Effect.void
			}

			if (!user) {
				const returnTo = captureAuthReturnToState(pathname, search, hash)
				storeAuthReturnTo(returnTo)
				return navigate({
					to: '/auth/signin',
				})
			}

			if (!organizationId && !pathname.includes('organizations')) {
				return navigate({ to: '/organizations/select' })
			}
			return Effect.void
		}).pipe(Effect.as(Component.noop)),
)

const identityChanged = (previous: Auth, next: Auth) =>
	previous.user !== next.user ||
	previous.organizationId !== next.organizationId ||
	previous.role !== next.role ||
	previous.roles !== next.roles

const redirectInputsChanged = (previous: Auth, next: Auth) =>
	previous.isLoading !== next.isLoading ||
	previous.user !== next.user ||
	previous.organizationId !== next.organizationId

const sameLocation = (left: Location, right: Location) =>
	left.pathname === right.pathname && left.search === right.search && left.hash === right.hash

const AuthEnforcerMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: opaque<Auth>() },
	ChangedLocation: { location: Location },
})

const locationOf = (state: ReturnType<typeof readRouter>['state']): Location => ({
	pathname: state.location.pathname,
	search: state.location.search,
	hash: state.location.hash,
})

// The port of `AuthEnforcer`: it identifies the user to Sentry and redirects an unauthenticated user to sign-in, and a
// user without an organization to the organization picker. It draws its children as they are.
const AuthEnforcer = Html.component({
	name: 'AuthEnforcer',
	props: Schema.Struct({}),
	model: Schema.Struct({ auth: opaque<Auth>(), location: Location }),
	message: AuthEnforcerMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: ($) => {
		const auth = readBridge(AuthBridge)
		const location = locationOf(readRouter().state)
		return $.set({ auth, location }).run(IdentifyUser.make({ auth })).run(EnforceAuth.make({ auth, location }))
	},
	update: {
		ChangedAuth: ($, { auth }) => {
			const previous = $.model.auth
			const step = $.evolve({ auth })
			const identified = identityChanged(previous, auth) ? step.run(IdentifyUser.make({ auth })) : step
			return redirectInputsChanged(previous, auth)
				? identified.run(EnforceAuth.make({ auth, location: $.model.location }))
				: identified
		},
		ChangedLocation: ($, { location }) =>
			$.evolve({ location }).run(EnforceAuth.make({ auth: $.model.auth, location })),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(Stream.map((auth) => AuthEnforcerMessage.ChangedAuth({ auth }))),
		),
		Subscription.make(
			'location',
			routerStateStream((state) => state.location).pipe(
				Stream.map((location) => ({
					pathname: location.pathname,
					search: location.search,
					hash: location.hash,
				})),
				Stream.changesWith(sameLocation),
				Stream.map((location) => AuthEnforcerMessage.ChangedLocation({ location })),
			),
		),
	],
	view: (h) => h.slots.children,
})

// -- The AuthKit provider ------------------------------------------------------------------------------------------------

type AuthClient = Pick<
	Auth,
	| 'signIn'
	| 'signUp'
	| 'getUser'
	| 'getAccessToken'
	| 'signOut'
	| 'switchToOrganization'
	| 'getSignInUrl'
	| 'getSignUpUrl'
>

type AuthState = Pick<
	Auth,
	| 'isLoading'
	| 'user'
	| 'role'
	| 'roles'
	| 'organizationId'
	| 'permissions'
	| 'featureFlags'
	| 'impersonator'
	| 'authenticationMethod'
>

// `initialState` of `@workos-inc/authkit-react`.
const INITIAL_AUTH_STATE: AuthState = {
	isLoading: true,
	user: null,
	role: null,
	roles: null,
	organizationId: null,
	permissions: [],
	featureFlags: [],
	impersonator: null,
	authenticationMethod: null,
}

// `NOOP_CLIENT` of `@workos-inc/authkit-react`: what `useAuth()` offers until the client is created.
const NOOP_CLIENT: AuthClient = {
	signIn: async () => {},
	signUp: async () => {},
	getUser: () => null,
	getAccessToken: () => Promise.reject(new LoginRequiredError()),
	switchToOrganization: () => Promise.resolve(),
	signOut: async () => {},
	getSignInUrl: async () => '',
	getSignUpUrl: async () => '',
}

// The poor-man's "deep equality" check of the AuthKit provider: a refresh that changes nothing keeps the value.
const isEquivalentWorkOSSession = (a: AuthState, b: AuthState) =>
	a.user?.updatedAt === b.user?.updatedAt &&
	a.organizationId === b.organizationId &&
	a.role === b.role &&
	a.roles === b.roles &&
	a.permissions.length === b.permissions.length &&
	a.permissions.every((permission, index) => permission === b.permissions[index]) &&
	a.featureFlags.length === b.featureFlags.length &&
	a.featureFlags.every((flag, index) => flag === b.featureFlags[index]) &&
	a.impersonator?.email === b.impersonator?.email &&
	a.impersonator?.reason === b.impersonator?.reason &&
	a.authenticationMethod === b.authenticationMethod

// `handleRefresh` of the AuthKit provider, without the `onRefresh` callback the app never passed.
const stateAfterRefresh = (previous: AuthState, response: OnRefreshResponse): AuthState => {
	const { user, accessToken, organizationId = null, impersonator = null, authenticationMethod = null } = response
	const { role = null, roles = null, permissions = [], feature_flags: featureFlags = [] } = getClaims(accessToken)
	const next = {
		...previous,
		user,
		organizationId,
		role,
		roles,
		permissions,
		featureFlags,
		impersonator,
		authenticationMethod,
	}
	return isEquivalentWorkOSSession(previous, next) ? previous : next
}

const authOf = (client: AuthClient, state: AuthState): Auth => ({ ...client, ...state })

const publishAuth = (auth: Auth) => {
	stageBridge(AuthBridge, auth)
	announceBridge()
}

// `onRedirectCallback` of the AuthKit provider: welcome the user, then go to the organization picker or back to where
// they were. Deferred, as React's `setTimeout`s were: the callback fires while the client is still being created.
const handleRedirectCallback = ({
	user,
	organizationId,
}: {
	readonly user: NonNullable<Auth['user']>
	readonly organizationId?: string | undefined
}) => {
	toast.success(`Welcome${user.firstName ? `, ${user.firstName}` : '!'}`)

	if (!organizationId) {
		setTimeout(() => void readRouter().navigate({ to: '/organizations/select', replace: true }), 0)
		return
	}

	const returnTo = consumeAuthReturnTo()
	logger.info('[AuthProvider] Restoring stored return route after auth callback', { returnTo })
	setTimeout(() => {
		const router = readRouter()
		if (returnTo) {
			// SAFETY: the stored return route is a pathname, search object and hash the router parsed before sign-in.
			void router.navigate({
				to: returnTo.pathname,
				search: returnTo.search,
				hash: returnTo.hash,
				replace: true,
			} as never)
			return
		}

		void router.navigate({ to: '/artifacts', replace: true })
	}, 0)
}

// `onRefreshFailure` of the AuthKit provider. Refresh failing is expected auth-lifecycle churn (expired/rotated
// session): toast + redirect, but do not report to Sentry.
const handleRefreshFailure = (error: unknown) => {
	console.error('Auth refresh failed:', error)
	toast.error('Session expired. Please sign in again.')
	setTimeout(() => void readRouter().navigate({ to: '/auth/signin' }), 2000)
}

const reportClientFailure = (error: unknown) => {
	// Never leave the app wedged on `isLoading: true` if client initialization rejects (e.g. a crafted callback URL).
	console.error(error)
}

const AuthProviderMessage = UiSchema.TaggedEnum({
	CreatedClient: { client: opaque<AuthClient>(), user: opaque<Auth['user']>() },
	FailedCreateClient: {},
	RefreshedSession: { response: opaque<OnRefreshResponse>() },
})

// The AuthKit provider's effect: create the client (after a zero delay, as its `setTimeout` did) and report it, and every
// refresh, as messages. Stopping the Subscription interrupts a creation in flight, as its `cancelled` flag did.
const authClientStream = (): Stream.Stream<typeof AuthProviderMessage.Type> =>
	Stream.callback<typeof AuthProviderMessage.Type>((queue) =>
		Effect.gen(function* () {
			yield* Effect.sleep(0)
			const client = yield* Effect.tryPromise(() =>
				createClient(env.VITE_PUBLIC_WORKOS_CLIENT_ID, {
					redirectUri: `${window.location.origin}/auth/callback`,
					// TODO: set devMode back to `import.meta.env.DEV` once we have a WorkOS custom domain set up
					devMode: true,
					onRedirectCallback: handleRedirectCallback,
					onRefresh: (response) => {
						Queue.offerUnsafe(queue, AuthProviderMessage.RefreshedSession({ response }))
					},
					onRefreshFailure: handleRefreshFailure,
				}),
			).pipe(
				Effect.tapError((error) =>
					Effect.sync(() => {
						reportClientFailure(error)
						Queue.offerUnsafe(queue, AuthProviderMessage.FailedCreateClient())
					}),
				),
				Effect.option,
			)
			if (Option.isNone(client)) {
				return
			}
			const created = client.value
			Queue.offerUnsafe(
				queue,
				AuthProviderMessage.CreatedClient({
					client: {
						getAccessToken: created.getAccessToken.bind(created),
						getUser: created.getUser.bind(created),
						signIn: created.signIn.bind(created),
						signUp: created.signUp.bind(created),
						signOut: created.signOut.bind(created),
						switchToOrganization: created.switchToOrganization.bind(created),
						getSignInUrl: created.getSignInUrl.bind(created),
						getSignUpUrl: created.getSignUpUrl.bind(created),
					},
					user: created.getUser(),
				}),
			)
		}),
	)

/**
 * `AuthProvider` without AuthKit's React provider: it creates the AuthKit client (`@workos-inc/authkit-js`, with the
 * options the React provider passed) and owns the value `useAuth()` returned, publishing it into `AuthBridge` (first in
 * `init`, then in the update that changes it). Under it sit the API provider (`ApiBridge`) and `AuthEnforcer`.
 * Draw it as `AuthProvider(h, { props: {}, slots: { children: app } })`.
 */
export const AuthProvider = Html.component({
	name: 'AuthProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({ client: opaque<AuthClient>(), state: opaque<AuthState>() }),
	message: AuthProviderMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: ($) => {
		publishAuth(authOf(NOOP_CLIENT, INITIAL_AUTH_STATE))
		return $.set({ client: NOOP_CLIENT, state: INITIAL_AUTH_STATE })
	},
	update: {
		CreatedClient: ($, { client, user }) => {
			const state = { ...$.model.state, isLoading: false, user }
			publishAuth(authOf(client, state))
			return $.evolve({ client, state })
		},
		FailedCreateClient: ($) => {
			const state = { ...$.model.state, isLoading: false, user: null }
			publishAuth(authOf($.model.client, state))
			return $.evolve({ state })
		},
		RefreshedSession: ($, { response }) => {
			const state = stateAfterRefresh($.model.state, response)
			if (state === $.model.state) {
				return $.model
			}
			publishAuth(authOf($.model.client, state))
			return $.evolve({ state })
		},
	},
	subscriptions: () => [Subscription.make('workos-client', authClientStream())],
	view: (h) =>
		ApiProvider(h, {
			props: {},
			slots: { children: AuthEnforcer(h, { props: {}, slots: { children: h.slots.children } }) },
		}),
})
