import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { RiptideApiContract } from '@humanlayer/riptide-api-contract/contract-router'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/runtime/bridge'
import { opaque } from '@humanlayer/ui/runtime/opaque'
import { createORPCClient, onError, ORPCError } from '@orpc/client'
import type { ContractRouterClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi-client'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import * as Sentry from '@sentry/react'
import type { useAuth } from '@workos-inc/authkit-react'
import { Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ApiBridge, AuthBridge } from '@/app/bridge-keys'
import { readRouter } from '@/app/router'
import { env } from '@/env'
import { showBillingRequiredToast } from '@/lib/billing-required-toast'

export function createApiClient(
	getAccessToken?: () => Promise<string>,
	signOut?: () => void,
	navigate?: (opts: { to: string }) => void,
	roles?: string[],
) {
	const link = new OpenAPILink(RiptideApiContract, {
		url: `${env.VITE_PUBLIC_RIPTIDE_API_ORIGIN}/rpc/api/v1`,
		headers: async () => {
			if (getAccessToken) {
				const token = await getAccessToken().catch(() => null)
				if (token) return { Authorization: `Bearer ${token}` }
			}
			return {}
		},
		interceptors: [
			onError((error) => {
				if (!(error instanceof ORPCError) || !error.defined) return

				console.error('Riptide API oRPC Client Error:', error)

				switch (error.code) {
					case 'UNAUTHORIZED':
						toast.warning('Your session has expired. Please sign in again.')
						if (signOut && navigate) {
							setTimeout(() => {
								signOut()
								navigate({ to: '/auth/signin' })
							}, 2000)
						}
						break

					case 'ORGANIZATION_REQUIRED':
						toast.info('Please select an organization to continue')
						if (navigate) {
							navigate({ to: '/organizations/select' })
						}
						break

					case 'BILLING_REQUIRED': {
						const isAdmin = roles?.includes('admin') ?? false
						showBillingRequiredToast(isAdmin, navigate)
						break
					}

					case 'FORBIDDEN':
						toast.error("You don't have permission to perform this action.")
						break

					case 'ALREADY_A_MEMBER':
						toast.warning(error.message || 'This user is already a member of the organization')
						break

					case 'ALREADY_INVITED':
						toast.warning(error.message || 'This user has already been invited')
						break

					case 'INPUT_VALIDATION_FAILED': {
						Sentry.captureException(error, {
							tags: { error_type: 'validation_error' },
							extra: { validation_errors: error.data },
						})
						const validationMessage = error.message || 'Please check your input and try again.'
						toast.error(`Validation error: ${validationMessage}`)
						break
					}

					case 'INVALID_PROMO_CODE':
						toast.error('This promo code is not valid.')
						break

					case 'NETWORK_ERROR':
						toast.error('Connection issue. Please check your internet connection.')
						break

					case 'SERVER_ERROR':
					case 'INTERNAL_SERVER_ERROR':
						Sentry.captureException(error, {
							tags: { error_type: 'internal_server_error' },
							extra: { error_data: error.data },
						})
						toast.error('Something went wrong on our end. Please try again later.')
						break

					default:
						if (!['NETWORK_ERROR', 'FORBIDDEN', 'UNAUTHORIZED'].includes(error.code)) {
							Sentry.captureException(error, {
								tags: {
									error_type: 'unexpected_api_error',
									error_code: error.code,
								},
								extra: { error_data: error.data },
							})
						}
						toast.error(error.message || 'An unexpected error occurred. Please try again.')
				}
			}),
		],
	})

	const client: JsonifiedClient<ContractRouterClient<typeof RiptideApiContract>> = createORPCClient(link)
	const queryClient = createTanstackQueryUtils(client)

	return { client, queryClient }
}

export type ApiClient = ReturnType<typeof createApiClient>

/** What `useRiptideApi()` returns: the raw client, the query-wrapped client and who they are signed in as. */
export type RiptideApi = ApiClient & { authScope: { userId: string | null; organizationId: string | null } }

type Auth = ReturnType<typeof useAuth>

// What `useRiptideApi()` built inside its `useMemo`, for one auth value.
const buildApi = (auth: Auth): RiptideApi => {
	const { getAccessToken, signOut, user, organizationId, roles } = auth
	const navigate = (options: { to: string }) => {
		// SAFETY: the interceptor only navigates to the app's own routes ('/auth/signin', '/organizations/select', '/settings').
		void readRouter().navigate(options as Parameters<ReturnType<typeof readRouter>['navigate']>[0])
	}
	const api = createApiClient(user ? getAccessToken : undefined, signOut, navigate, roles ?? undefined)
	const authScope = { userId: user?.id ?? null, organizationId: organizationId ?? null }
	return { ...api, authScope }
}

// `useMemo`'s dependencies of `useRiptideApi`: the client is rebuilt when one of them changes.
const apiInputsChanged = (previous: Auth, next: Auth) =>
	previous.getAccessToken !== next.getAccessToken ||
	previous.signOut !== next.signOut ||
	previous.roles !== next.roles ||
	previous.user?.id !== next.user?.id ||
	previous.organizationId !== next.organizationId

const publishApi = (api: RiptideApi) => {
	stageBridge(ApiBridge, api)
	announceBridge()
}

const ApiProviderMessage = UiSchema.TaggedEnum({
	ChangedAuth: { auth: opaque<Auth>() },
})

/**
 * `useRiptideApi()` as a provider: it rebuilds the oRPC client when auth changes and publishes it into `ApiBridge`
 * (`apiQueryStream`, `readApi` and the ports read it there), first in `init`, then in the update that changes it. It sits
 * under the auth provider, above everything that called the hook. Draw it as `ApiProvider(h, { props: {}, slots: { children } })`.
 */
export const ApiProvider = Html.component({
	name: 'ApiProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({ auth: opaque<Auth>() }),
	message: ApiProviderMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: ($) => {
		const auth = readBridge(AuthBridge)
		publishApi(buildApi(auth))
		return $.set({ auth })
	},
	update: {
		ChangedAuth: ($, { auth }) => {
			if (!apiInputsChanged($.model.auth, auth)) {
				return $.model
			}
			publishApi(buildApi(auth))
			return $.evolve({ auth })
		},
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(Stream.map((auth) => ApiProviderMessage.ChangedAuth({ auth }))),
		),
	],
	view: (h) => h.slots.children,
})
