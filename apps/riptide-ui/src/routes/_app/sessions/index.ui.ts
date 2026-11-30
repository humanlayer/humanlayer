import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { sessionsSearchSchema, type SessionsRouteTab } from '@/components/sessions-page/sessionsRoute'
import { SessionsRoutePage } from '@/components/sessions-page/SessionsRoutePage.ui'
import { readRouter, searchParamStream } from '@/effect-ui/router.ui'

const SessionsIndexRouteMessage = UiSchema.TaggedEnum({
	ChangedTab: { tab: opaque<SessionsRouteTab>() },
})

// SAFETY: the router parses search params into an object, as `Route.useSearch()` assumed.
const searchNow = () => readRouter().state.location.search as Readonly<Record<string, unknown>>

// The route's `validateSearch` result for `tab`: a value the schema does not know reads as none.
const tabOf = (value: unknown): SessionsRouteTab => {
	const parsed = sessionsSearchSchema.shape.tab.safeParse(value)
	return parsed.success ? parsed.data : undefined
}

// The page of `/_app/sessions/`: the sessions list on the tab the search names. Draw it as
// `SessionsIndexRoute(h, { props: {} })` where the router bridge is published.
export const SessionsIndexRoute = Html.component({
	name: 'SessionsIndexRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ tab: opaque<SessionsRouteTab>() }),
	message: SessionsIndexRouteMessage,
	restore: false,
}).make({
	init: () => ({ tab: tabOf(searchNow().tab) }),
	update: {
		ChangedTab: ($, { tab }) => $.evolve({ tab }),
	},
	subscriptions: () => [
		Subscription.make(
			'tab',
			searchParamStream('tab').pipe(
				Stream.map((tab) => SessionsIndexRouteMessage.ChangedTab({ tab: tabOf(tab) })),
			),
		),
	],
	view: (h, { tab }) => SessionsRoutePage(h, { props: { tab, routeTo: '/sessions' } }),
})
