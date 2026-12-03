import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { announceBridge, bridgeStream, readBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { useAuth } from '@workos-inc/authkit-react'
import { Schema, Stream } from 'effect'

import { ApiBridge, AuthBridge } from '@/effect-ui/bridge-keys'
import { readRouter } from '@/effect-ui/router.ui'

import { createApiClient, type RiptideApi } from './client'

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
