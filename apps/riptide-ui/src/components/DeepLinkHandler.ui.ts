import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { handleDeepLinkUrl } from '@/domains/deep-links/handler'
import { navigate } from '@/effect-ui/router.ui'
import { onDeepLink, takePendingDeepLink } from '@/integrations/desktop/deep-links'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

const DeepLinkHandlerMessage = UiSchema.TaggedEnum({
	ReceivedDeepLink: { url: Schema.String },
	CompletedHandleDeepLink: { openHref: Schema.NullOr(Schema.String) },
})

export const DeepLinkHandlerProps = Schema.Struct({
	// `useHorizontalTabs().isAvailable`: a navigation link then opens as a tab instead of navigating.
	areHorizontalTabsAvailable: Schema.Boolean,
})

// `openIncomingDestination(href)` of the horizontal tabs: the parent maps it to the provider's `RequestedOpenIncomingDestination`.
export const DeepLinkHandlerEvents = UiSchema.TaggedEnum({
	RequestedOpenIncomingDestination: { href: Schema.String },
})

const reportDrainFailure = (error: unknown) => {
	logger.error('[DeepLink] Failed to drain pending deep link:', error)
	captureException(error instanceof Error ? error : new Error(String(error)), {
		tags: { action: 'takePendingDeepLink' },
	})
}

// Listens for the desktop's deep links and drains the ones that arrived before the listener: each is a message.
const DeepLinks = Stream.callback<typeof DeepLinkHandlerMessage.Type>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			let disposed = false
			let removeListener: (() => void) | null = null
			const receive = (url: string) => {
				Queue.offerUnsafe(queue, DeepLinkHandlerMessage.ReceivedDeepLink({ url }))
			}
			void onDeepLink((link) => {
				if (!disposed) {
					receive(link.url)
				}
			})
				.then((unlisten) => {
					if (unlisten === null) {
						return
					}
					if (disposed) {
						unlisten()
					} else {
						removeListener = unlisten
					}
				})
				.catch(reportDrainFailure)
			const drainPendingLinks = async () => {
				while (!disposed) {
					const link = await takePendingDeepLink()
					if (link === null) {
						return
					}
					receive(link.url)
				}
			}
			void drainPendingLinks().catch(reportDrainFailure)
			return () => {
				disposed = true
				const listener = removeListener
				removeListener = null
				listener?.()
			}
		}),
		(stop) => Effect.sync(stop),
	),
)

const HandleDeepLink = Command.make(
	'app/deep-link-handler/HandleDeepLink',
	{ args: { url: Schema.String, openInTabs: Schema.Boolean } },
	({ url, openInTabs }) =>
		Effect.suspend(() => {
			const outcome: { navigateHref: string | null; openHref: string | null } = {
				navigateHref: null,
				openHref: null,
			}
			handleDeepLinkUrl(
				url,
				({ href }) => {
					outcome.navigateHref = href
				},
				openInTabs
					? (href) => {
							outcome.openHref = href
						}
					: undefined,
			)
			const navigation =
				outcome.navigateHref === null
					? Effect.void
					: navigate({ href: outcome.navigateHref }).pipe(Effect.catchCause(() => Effect.void))
			return navigation.pipe(
				Effect.as(DeepLinkHandlerMessage.CompletedHandleDeepLink({ openHref: outcome.openHref })),
			)
		}),
)

// Handles desktop deep links. Draws nothing: it only sets up the deep link listener.
// Draw it as `DeepLinkHandler(h, { props: { areHorizontalTabsAvailable }, onEmit: { RequestedOpenIncomingDestination: ({ href }) => msg } })`.
export const DeepLinkHandler = Html.component({
	name: 'DeepLinkHandler',
	props: DeepLinkHandlerProps,
	model: Schema.Struct({}),
	message: DeepLinkHandlerMessage,
	events: DeepLinkHandlerEvents,
}).make({
	init: ($) => $.set({}),
	update: {
		ReceivedDeepLink: ($, { url }) =>
			$.run(HandleDeepLink.make({ url, openInTabs: $.props.areHorizontalTabsAvailable })),
		CompletedHandleDeepLink: ($, { openHref }) =>
			openHref === null
				? $.model
				: $.emit(DeepLinkHandlerEvents.RequestedOpenIncomingDestination({ href: openHref })),
	},
	subscriptions: () => [Subscription.make('deep-links', DeepLinks)],
	view: (h) => h.text(''),
})
