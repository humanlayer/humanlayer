import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { RiptideApiContract } from '@humanlayer/riptide-api-contract/contract-router'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/runtime/bridge'
import { opaque } from '@humanlayer/ui/runtime/opaque'
import { createORPCClient, ORPCError } from '@orpc/client'
import type { ContractRouterClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi-client'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import * as Sentry from '@sentry/react'
import type { useAuth } from '@workos-inc/authkit-react'
import { Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ApiBridge, AuthBridge } from '@/app/bridge-keys'
import { pathnameStream, readRouter } from '@/app/router'
import { showBillingRequiredToast } from '@/lib/billing-required-toast'
import { logger } from '@/lib/logger'
import type { NavigateFn } from '@/lib/settings-navigation'

/** Type alias for the Riptide API client */
export type RiptideApiClient = JsonifiedClient<ContractRouterClient<typeof RiptideApiContract>>

/** The TanStack Query wrapped client: `queryClient.sessions.update.queryOptions()` */
export type RiptideApiQueryClient = ReturnType<typeof createTanstackQueryUtils<RiptideApiClient>>

/** What the API provider publishes: the raw client, the query-wrapped client and who they are signed in as. */
export type RiptideApi = {
	client: RiptideApiClient
	queryClient: RiptideApiQueryClient
	authScope: { userId: string | null; organizationId: string | null }
}

/**
 * Default API origin for local development
 */
const DEFAULT_API_ORIGIN = 'http://localhost:8700'

export const riptideApiOrigin = import.meta.env.VITE_PUBLIC_RIPTIDE_API_ORIGIN || DEFAULT_API_ORIGIN

function getDefinedErrorDataMessage(error: { data?: unknown; message?: string }): string | undefined {
	if (!error.data || typeof error.data !== 'object') return undefined
	const message = (error.data as { message?: unknown }).message
	if (typeof message !== 'string' || message.trim().length === 0) return undefined
	if (message === error.message) return undefined
	return message
}

interface RiptideApiErrorOptions {
	context?: { silent?: boolean }
}

interface RiptideApiErrorDependencies {
	navigate: NavigateFn
	isOnOrgPages: boolean
	roles: readonly string[] | null | undefined
}

export function handleRiptideApiError(
	error: ORPCError<string, unknown>,
	options: RiptideApiErrorOptions | undefined,
	{ navigate, isOnOrgPages, roles }: RiptideApiErrorDependencies,
): void {
	if (options?.context?.silent) return

	logger.error(`Riptide API oRPC Client Error:`, error)
	const dataMessage = getDefinedErrorDataMessage(error)

	switch (error.code) {
		case 'UNAUTHORIZED':
			// A 401 also answers requests sent before sign-in finishes. Expired sessions go to sign-in through AuthKit's onRefreshFailure, or through AuthEnforcer at startup.
			break

		case 'ORGANIZATION_REQUIRED':
			if (!isOnOrgPages) {
				toast.info('Please select an organization to continue')
				navigate({ to: '/auth/organizations/select' })
			}
			break

		case 'BILLING_REQUIRED': {
			const isAdmin = roles?.includes('admin') ?? false
			showBillingRequiredToast(isAdmin, navigate)
			break
		}

		case 'TASK_SLUG_CONFLICT':
		case 'TASK_LAUNCH_CONFLICT':
			// Only the task composers call tasks.create and tasks.launchDraft, and they show these messages themselves.
			break

		case 'FORBIDDEN':
			toast.error("You don't have permission to perform this action.", {
				description: dataMessage,
			})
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
			toast.error(error.message || 'An unexpected error occurred. Please try again.', {
				description: dataMessage,
			})
	}
}

interface RiptideApiInterceptorOptions extends RiptideApiErrorOptions {
	next: () => Promise<unknown>
}

export function createRiptideApiErrorInterceptor(
	dependencies: RiptideApiErrorDependencies,
): (options: RiptideApiInterceptorOptions) => Promise<unknown> {
	return async (options) => {
		try {
			return await options.next()
		} catch (error) {
			if (options.context?.silent || !(error instanceof ORPCError) || !error.defined) throw error
			handleRiptideApiError(error, options, dependencies)
			throw error
		}
	}
}

type Auth = ReturnType<typeof useAuth>
type Api = ReturnType<typeof buildApi>

const isOnOrgPagesOf = (pathname: string) => pathname.includes('auth/organizations')

// What `useRiptideApi()` built inside its `useMemo`, for one auth value and one org-pages flag.
const buildApi = (auth: Auth, isOnOrgPages: boolean) => {
	const { getAccessToken, user, organizationId, roles } = auth
	const navigate: Parameters<typeof createRiptideApiErrorInterceptor>[0]['navigate'] = (options) =>
		readRouter().navigate(options)
	const link = new OpenAPILink(RiptideApiContract, {
		url: `${riptideApiOrigin}/rpc/api/v1`,
		headers: async () => {
			if (!user) {
				return {}
			}
			const accessToken = await getAccessToken()
			return accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
		},
		interceptors: [createRiptideApiErrorInterceptor({ navigate, isOnOrgPages, roles })],
	})

	// Raw client for direct API calls
	const client: JsonifiedClient<ContractRouterClient<typeof RiptideApiContract>> = createORPCClient(link)

	// TanStack Query wrapped client for hooks
	const queryClient = createTanstackQueryUtils(client)

	const authScope = { userId: user?.id ?? null, organizationId: organizationId ?? null }
	return { client, queryClient, authScope }
}

// `useMemo`'s dependencies of `useRiptideApi`: the client is rebuilt when one of them changes.
const apiInputsChanged = (previous: ApiInputs, next: ApiInputs) =>
	previous.auth.getAccessToken !== next.auth.getAccessToken ||
	previous.auth.user !== next.auth.user ||
	previous.auth.user?.id !== next.auth.user?.id ||
	previous.auth.organizationId !== next.auth.organizationId ||
	previous.isOnOrgPages !== next.isOnOrgPages ||
	previous.auth.roles !== next.auth.roles

interface ApiInputs {
	readonly auth: Auth
	readonly isOnOrgPages: boolean
}

const publishApi = (api: Api) => {
	stageBridge(ApiBridge, api)
	announceBridge()
}

const ApiProviderMessage = UiSchema.TaggedEnum({
	ChangedApiInputs: { auth: opaque<Auth>(), isOnOrgPages: Schema.Boolean },
})

/**
 * `useRiptideApi()` as a provider: it rebuilds the oRPC client when auth or the org-pages flag changes and publishes it
 * into `ApiBridge` (`apiQueryStream`, `readApi` and the ports read it there). It sits where the hook's first consumer
 * (`AuthEnforcer`) sat, under the auth provider. Draw it as `ApiProvider(h, { props: {}, slots: { children } })`.
 */
export const ApiProvider = Html.component({
	name: 'ApiProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({ auth: opaque<Auth>(), isOnOrgPages: Schema.Boolean }),
	message: ApiProviderMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: ($) => {
		const auth = readBridge(AuthBridge)
		const isOnOrgPages = isOnOrgPagesOf(readRouter().state.location.pathname)
		publishApi(buildApi(auth, isOnOrgPages))
		return $.set({ auth, isOnOrgPages })
	},
	update: {
		ChangedApiInputs: ($, { auth, isOnOrgPages }) => {
			if (!apiInputsChanged($.model, { auth, isOnOrgPages })) {
				return $.model
			}
			publishApi(buildApi(auth, isOnOrgPages))
			return $.evolve({ auth, isOnOrgPages })
		},
	},
	subscriptions: () => [
		Subscription.make(
			'api-inputs',
			Stream.zipLatest(
				bridgeStream(AuthBridge),
				pathnameStream().pipe(Stream.map(isOnOrgPagesOf), Stream.changes),
			).pipe(Stream.map(([auth, isOnOrgPages]) => ApiProviderMessage.ChangedApiInputs({ auth, isOnOrgPages }))),
		),
	],
	view: (h) => h.slots.children,
})
