import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { navigate } from '@/effect-ui/router.ui'
import { minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { BoardPage } from '@/minimalist/components/BoardPage.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

const BoardRouteMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
	RequestedCloseSidebarOnNarrowBoard: {},
})

const RedirectToHome = Command.make('app/board/RedirectToHome', { args: {} }, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

// The minimalist board; the standard interface has its own on the tasks page. Draw it under a `UiProvider`.
export const BoardRoute = Html.component({
	name: 'BoardRoute',
	props: Schema.Struct({}),
	// `null` until the layout setting is known, so the standard layout does not flash the board.
	model: Schema.Struct({ minimalist: Schema.NullOr(Schema.Boolean) }),
	message: BoardRouteMessage,
}).make({
	init: () => ({ minimalist: null }),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) =>
			!minimalist && $.model.minimalist !== false
				? $.evolve({ minimalist }).run(RedirectToHome.make({}))
				: $.evolve({ minimalist }),
		RequestedCloseSidebarOnNarrowBoard: ($) => $.send(UiProvider, UiStateMessage.RequestedSidebarCloseOnNarrow()),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => BoardRouteMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, { minimalist }) =>
		minimalist === true
			? BoardPage(h, {
					props: {},
					onEmit: {
						RequestedCloseSidebarOnNarrow: () => BoardRouteMessage.RequestedCloseSidebarOnNarrowBoard(),
					},
				})
			: h.text(''),
})
