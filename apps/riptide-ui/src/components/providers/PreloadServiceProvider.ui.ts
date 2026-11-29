import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge, RouterBridge } from '@/effect-ui/bridge-keys'
import { createPreloadService } from '@/services/preload-service'

// Registers the preload service in the router context while signed in, and clears it otherwise, as the provider's
// effect did: it runs again when the user, the organization or the token fetcher changes (the router is read when it runs).
// Draw it as `PreloadServiceProvider(h, { slots: { children: ... } })`.
export const PreloadServiceProvider = Html.component({
	name: 'PreloadServiceProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: () => [
		Subscription.make(
			'register-preload-service',
			bridgeStream(AuthBridge).pipe(
				Stream.changesWith(
					(left, right) =>
						left.user?.id === right.user?.id &&
						left.organizationId === right.organizationId &&
						left.getAccessToken === right.getAccessToken,
				),
				Stream.tap(() =>
					Effect.sync(() => {
						const { user, organizationId, getAccessToken } = readBridge(AuthBridge)
						const router = readBridge(RouterBridge)
						if (!user?.id || !organizationId) {
							router.update({ context: { ...router.options.context, preloadService: null } })
							return
						}
						const preloadService = createPreloadService({
							userId: user.id,
							organizationId,
							tokenFetcher: getAccessToken,
						})
						router.update({ context: { ...router.options.context, preloadService } })
					}),
				),
				Stream.drain,
			),
		),
	],
	view: (h) => h.slots.children,
})
