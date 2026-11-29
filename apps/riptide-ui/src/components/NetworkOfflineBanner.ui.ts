import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { WifiOff } from 'lucide'

import { networkStatusStream, readNetworkStatus } from '@/hooks/useNetworkStatus.ui'

const NetworkOfflineBannerMessage = UiSchema.TaggedEnum({
	ChangedNetwork: { status: Schema.Literals(['online', 'offline']) },
})

/**
 * Persistent banner displayed when the browser is offline.
 * Sync (both Electric and query-driven) is unavailable without a network
 * connection, so we surface this prominently above the app content.
 */
export const NetworkOfflineBanner = Html.component({
	name: 'NetworkOfflineBanner',
	props: Schema.Struct({}),
	model: Schema.Struct({ status: Schema.Literals(['online', 'offline']) }),
	message: NetworkOfflineBannerMessage,
}).make({
	init: ($) => $.set({ status: readNetworkStatus() }),
	update: {
		ChangedNetwork: ($, { status }) => $.evolve({ status }),
	},
	subscriptions: () => [
		Subscription.make(
			'network',
			networkStatusStream().pipe(Stream.map((status) => NetworkOfflineBannerMessage.ChangedNetwork({ status }))),
		),
	],
	view: (h, model) => {
		if (model.status !== 'offline') {
			return h.text('')
		}
		return h.div
			.attrs({ role: 'alert' })
			.class(
				'flex items-center gap-2 px-4 py-2 bg-destructive/10 border-b border-destructive/20 text-destructive text-sm',
			)
			.children(
				Icon(h, 'WifiOff', WifiOff, { class: 'h-4 w-4 shrink-0' }),
				h.span.children('Network offline: sync is unavailable and will resume when your connection is online.'),
			)
	},
})
