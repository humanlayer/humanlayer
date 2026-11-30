import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { RiptideApiContract } from '@humanlayer/riptide-api-contract/contract-router'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { createORPCClient } from '@orpc/client'
import type { ContractRouterClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi-client'
import { OpenAPILink } from '@orpc/openapi-client/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import type { useAuth } from '@workos-inc/authkit-react'
import { Schema, Stream } from 'effect'

import { ApiBridge, AuthBridge } from '@/effect-ui/bridge-keys'
import { pathnameStream, readRouter } from '@/effect-ui/router.ui'

import { createRiptideApiErrorInterceptor, riptideApiOrigin } from './client'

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
