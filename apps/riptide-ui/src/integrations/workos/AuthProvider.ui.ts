import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import { createClient, getClaims, LoginRequiredError, type OnRefreshResponse } from '@workos-inc/authkit-js'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Option, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { setElectronSentryIdentity } from '@/integrations/electron/sentry-identity'
import { isPublicBrowserRoute, isSharedArtifactRoute } from '@/lib/auth-routing'
import { logger } from '@/lib/logger'
import { isElectron, isTauri } from '@/lib/utils'
import { ApiProvider } from '@/orpc/client.ui'
import { captureAuthReturnToState, consumeAuthReturnTo, storeAuthReturnTo } from '@/utils/auth-route-state'

type Auth = ReturnType<typeof useAuth>

const hasOAuthParams = () => {
	const searchParams = new URLSearchParams(window.location.search)
	return searchParams.has('code') || searchParams.has('state') || searchParams.has('error')
}

const AuthEnforcerMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: opaque<Auth>() },
	ChangedLocation: { pathname: Schema.String, search: opaque<unknown>() },
	ChangedOrganizationName: { organizationName: Schema.NullOr(Schema.String) },
})

const authInputsChanged = (previous: Auth, next: Auth) =>
	previous.user !== next.user ||
	previous.isLoading !== next.isLoading ||
	previous.organizationId !== next.organizationId ||
	previous.role !== next.role ||
	previous.roles !== next.roles ||
	previous.featureFlags !== next.featureFlags

// The Sentry half of the effect: only when there is a user.
const updateSentryUser = (auth: Auth, organizationName: string | null) => {
	const { user, organizationId, role, roles, featureFlags } = auth
	if (!user) {
		return
	}
	try {
		// Note: These fields are subject to allowlist filtering in scrubSensitiveData()
		// See: src/integrations/sentry/sentry.ts - only id, email, organizationId,
		// organizationName, role, roles, and featureFlags are preserved
		Sentry.setUser({
			id: user.id,
			email: user.email,
			organizationId,
			organizationName: organizationName ?? undefined,
			roles: roles,
			role: role,
			featureFlags: featureFlags,
		})

		Sentry.setContext(
			'organization',
			organizationId ? { id: organizationId, name: organizationName ?? undefined } : null,
		)
		if (isElectron()) {
			void setElectronSentryIdentity({
				userId: user.id,
				email: user.email,
				organizationId: organizationId ?? undefined,
				organizationName: organizationName ?? undefined,
			}).catch((error) => logger.error('Unable to update Electron main Sentry identity', error))
		}
		logger.info('Sentry user context updated')
	} catch (error: unknown) {
		logger.error('Unable to update sentry user info:', error)
	}
}

// The effect of `AuthEnforcer`: identify the user to Sentry, then redirect to sign-in or to the organization picker.
const EnforceAuth = Command.make(
	'app/auth/EnforceAuth',
	{
		args: {
			auth: opaque<Auth>(),
			organizationName: Schema.NullOr(Schema.String),
			pathname: Schema.String,
			search: opaque<unknown>(),
		},
	},
	({ auth, organizationName, pathname, search }) =>
		Effect.suspend(() => {
			const { isLoading, user, organizationId } = auth
			updateSentryUser(auth, organizationName)

			// wait for loading to finish before redirecting to signin
			if (isLoading) {
				logger.debug('waiting for loading to finish')
				return Effect.void
			}

			if (!user && isElectron()) {
				Sentry.setUser(null)
				Sentry.setContext('organization', null)
				void setElectronSentryIdentity({ userId: null }).catch((error) =>
					logger.error('Unable to clear Electron main Sentry identity', error),
				)
			}

			// allow auth page without auth
			if (isPublicBrowserRoute(pathname)) {
				return Effect.void
			}

			// Don't redirect if we have OAuth params in the URL - AuthKit is processing them
			// This prevents redirect loops when OAuth callback is being processed
			if (hasOAuthParams()) {
				return Effect.void
			}

			// Redirect to login if not authenticated
			if (!user) {
				const returnState = captureAuthReturnToState(pathname, search)
				storeAuthReturnTo(returnState)
				logger.info('[AuthProvider] Loading finished, user not found, redirecting to sign in', { returnState })
				return navigate({ to: '/auth/signin', search: { context: undefined, organizationId: undefined } })
			}

			// Redirect to organization selection if no org selected
			if (!organizationId && !pathname.includes('auth/organizations')) {
				logger.debug('navigating to organization selection')
				return navigate({ to: '/auth/organizations/select' })
			}
			return Effect.void
		}).pipe(Effect.as(Component.noop)),
)

// Persist the selected organization to localStorage for future sessions.
const PersistSelectedOrganization = Command.make(
	'app/auth/PersistSelectedOrganization',
	{ args: { organizationId: Schema.NullOr(Schema.String) } },
	({ organizationId }) =>
		Effect.sync(() => {
			if (organizationId) {
				localStorage.setItem('lastSelectedOrganization', organizationId)
			}
		}).pipe(Effect.as(Component.noop)),
)

const AuthEnforcerModel = Schema.Struct({
	auth: opaque<Auth>(),
	organizationName: Schema.NullOr(Schema.String),
	pathname: Schema.String,
	search: opaque<unknown>(),
	isProcessingOAuthCallback: Schema.Boolean,
})

const persistOrganization = (auth: Auth) =>
	PersistSelectedOrganization.make({ organizationId: auth.organizationId ?? null })

const enforce = (model: typeof AuthEnforcerModel.Type) =>
	EnforceAuth.make({
		auth: model.auth,
		organizationName: model.organizationName,
		pathname: model.pathname,
		search: model.search,
	})

/**
 * Neutral boot state held until auth resolves. It deliberately matches the sync
 * placeholder the detail pages render, so a cold deep link reads as one continuous
 * load instead of a sequence of contradictory screens.
 */
export const AuthBootScreen = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex h-full w-full flex-1 items-center justify-center bg-background')
		.children(SyncGridAnimation(h, { variant: 'snake', size: 'lg', speed: 120, class: 'text-accent' }))

// The port of `AuthEnforcer`, the part of `AuthProvider` below AuthKit's provider (which is a React provider and has no
// port): it reads auth and the router from their bridges, so it runs once the root publishes them. Draw it as
// `AuthEnforcer(h, { props: {}, slots: { children: app } })`.
// Nothing auth-dependent may render before auth resolves. Electric marks a shape "ready" on *any* error, including the
// AccessTokenUnavailableError the token fetcher throws while auth is still loading, so a collection created without a
// token reports isReady with zero rows. Pages that branch on that then claim the row does not exist: opening a session
// deep link cold showed "Session Not Found" before the sign-in redirect had even started. Routes that must render
// without a resolved session are excluded.
export const AuthEnforcer = Html.component({
	name: 'AuthEnforcer',
	props: Schema.Struct({}),
	model: AuthEnforcerModel,
	message: AuthEnforcerMessage,
	slots: ['children'],
}).make({
	init: ($) => {
		const auth = readBridge(AuthBridge)
		const { pathname, search } = readRouter().state.location
		const model = {
			auth,
			organizationName: null,
			pathname,
			search,
			isProcessingOAuthCallback: hasOAuthParams(),
		}
		return $.set(model).run(enforce(model)).run(persistOrganization(auth))
	},
	update: {
		ChangedAuth: ($, { auth }) => {
			const changed = authInputsChanged($.model.auth, auth)
			const model = { ...$.model, auth, isProcessingOAuthCallback: hasOAuthParams() }
			const step = $.set(model)
			if (!changed) {
				return step
			}
			const enforced = step.run(enforce(model))
			return auth.organizationId === $.model.auth.organizationId
				? enforced
				: enforced.run(persistOrganization(auth))
		},
		ChangedLocation: ($, { pathname, search }) => {
			const model = { ...$.model, pathname, search, isProcessingOAuthCallback: hasOAuthParams() }
			return $.set(model).run(enforce(model))
		},
		ChangedOrganizationName: ($, { organizationName }) => {
			if (organizationName === $.model.organizationName) {
				return $.model
			}
			const model = { ...$.model, organizationName, isProcessingOAuthCallback: hasOAuthParams() }
			return $.set(model).run(enforce(model))
		},
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(Stream.map((auth) => AuthEnforcerMessage.ChangedAuth({ auth }))),
		),
		Subscription.make(
			'location',
			routerStateStream((state) => state.location).pipe(
				Stream.map(({ pathname, search }) => ({ pathname, search })),
				Stream.changesWith((left, right) => left.pathname === right.pathname && left.search === right.search),
				Stream.map((location) => AuthEnforcerMessage.ChangedLocation(location)),
			),
		),
		// Fetch organizations to get the active organization name
		Subscription.make(
			'active-organization',
			[!!model.auth.user && !!model.auth.organizationId, model.auth.organizationId ?? null],
			([enabled, organizationId]) =>
				apiQueryStream((api) =>
					api.queryClient.auth.user.organizations.list.queryOptions({
						enabled: enabled === true,
						staleTime: 30_000,
					}),
				).pipe(
					Stream.map(
						({ data }) =>
							data?.organizations?.find((org) => org.organizationId === organizationId)
								?.organizationName ?? null,
					),
					Stream.changes,
					Stream.map((organizationName) => AuthEnforcerMessage.ChangedOrganizationName({ organizationName })),
				),
		),
	],
	view: (h, model) => {
		const { isLoading, user, organizationId } = model.auth
		const isAuthRoute = model.pathname === '/auth/signin' || model.pathname === '/auth/signout'
		const isOrganizationRoute = model.pathname.includes('auth/organizations')
		const isAuthResolved = !isLoading && !!user && !!organizationId
		if (
			!isAuthResolved &&
			!isAuthRoute &&
			!isOrganizationRoute &&
			!model.isProcessingOAuthCallback &&
			!isSharedArtifactRoute(model.pathname)
		) {
			return AuthBootScreen(h)
		}
		return h.slots.children
	},
})

// -- The AuthKit provider ----------------------------------------------------------------------------------------------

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

// DEV ONLY. `VITE_PUBLIC_WORKOS_API_HOSTNAME=host[:port]` points AuthKit at a local fake WorkOS over plain HTTP: see
// apps/devstack/src/fake-workos/README.md. Unset, AuthKit talks to api.workos.com.
const workosApiOptions = () => {
	const [apiHostname, port] = (import.meta.env.VITE_PUBLIC_WORKOS_API_HOSTNAME ?? '').split(':')
	if (!apiHostname) return {}
	return { apiHostname, port: port ? Number(port) : undefined, https: false }
}

const redirectUriOf = () => {
	// In Tauri Pro builds, use the deep link callback URL
	// This allows us to open auth in system browser
	if ((isTauri() || isElectron()) && !import.meta.env.DEV) {
		return `${import.meta.env.VITE_PUBLIC_DEEP_LINK_SCHEME || 'riptide'}://oauth/callback`
	}
	// For web or non-Pro builds, use the window origin
	return window ? `${window.location.origin}` : undefined
}

// `onRedirectCallback` of the AuthKit provider: welcome the user, then go back to where they were.
const handleRedirectCallback = ({ user }: { readonly user: NonNullable<Auth['user']> }) => {
	logger.info('Auth callback - user:', user)
	toast.success(`Welcome${user.firstName ? `, ${user.firstName}` : '!'}`)

	const returnTo = consumeAuthReturnTo()
	// Deferred: the callback fires while the client is still being created, so a synchronous navigate() would be
	// swallowed by the state change that follows it.
	setTimeout(() => {
		const router = readRouter()
		if (returnTo) {
			logger.info('[AuthProvider] Restoring stored return route after auth callback', { returnTo })
			// SAFETY: the stored return route is a pathname and a search object the router parsed before sign-in.
			void router.navigate({ to: returnTo.pathname, search: returnTo.search, replace: true } as never)
			return
		}
		void router.navigate({ to: '/', replace: true })
	}, 0)
}

// `onRefreshFailure` of the AuthKit provider.
const handleRefreshFailure = (error: unknown) => {
	toast.error('Session expired. Please sign in again.')
	console.error('refresh failed:', error)
	// Navigate to sign-in page - it will handle browser auth for Tauri Pro
	setTimeout(() => {
		void readRouter().navigate({ to: '/auth/signin' })
	}, 2000)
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
				createClient(import.meta.env.VITE_PUBLIC_WORKOS_CLIENT_ID, {
					redirectUri: redirectUriOf(),
					...workosApiOptions(),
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
 * `AuthProvider` without AuthKit's React provider: it creates the AuthKit client (`@workos-inc/authkit-js`) and owns the
 * value `useAuth()` returned, publishing it into `AuthBridge` (first in `init`, then in the update that changes it). Under
 * it sit the API provider and `AuthEnforcer`. Draw it as `AuthProvider(h, { props: {}, slots: { children: app } })`.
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
