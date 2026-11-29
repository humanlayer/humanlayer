import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { setElectronSentryIdentity } from '@/integrations/electron/sentry-identity'
import { isPublicBrowserRoute, isSharedArtifactRoute } from '@/lib/auth-routing'
import { logger } from '@/lib/logger'
import { isElectron } from '@/lib/utils'
import { captureAuthReturnToState, storeAuthReturnTo } from '@/utils/auth-route-state'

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
