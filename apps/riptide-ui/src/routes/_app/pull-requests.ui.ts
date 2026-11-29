import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { PullRequestsPage } from '@/minimalist/components/PullRequestsPage.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

const PullRequestsRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
	RequestedToastPullRequests: { text: Schema.String },
})

const RedirectToHome = Command.make('app/pull-requests/RedirectToHome', { args: {} }, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

// The pull request inbox exists only in the minimalist interface; the standard layout is sent to `/`.
export const PullRequestsRoute = Html.component({
	name: 'PullRequestsRoute',
	props: Schema.Struct({}),
	// `null` until the layout setting is known, so the standard layout does not flash the inbox.
	model: Schema.Struct({ minimalist: Schema.NullOr(Schema.Boolean) }),
	message: PullRequestsRouteMessage,
}).make({
	init: () => ({ minimalist: null }),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) =>
			!minimalist && $.model.minimalist !== false
				? $.evolve({ minimalist }).run(RedirectToHome.make({}))
				: $.evolve({ minimalist }),
		RequestedToastPullRequests: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => PullRequestsRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) =>
		minimalist === true
			? PullRequestsPage(h, {
					props: {},
					onEmit: {
						RequestedToast: ({ text }) => PullRequestsRouteMessage.RequestedToastPullRequests({ text }),
					},
				})
			: h.text(''),
})
