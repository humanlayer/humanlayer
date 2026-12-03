import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation'
import { bridgeStream } from '@humanlayer/ui/runtime/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/app/bridge-keys'
import { navigate } from '@/app/router'

const IndexRouteMessage = UiSchema.TaggedEnum({
	ChangedSignedIn: { signedIn: Schema.Boolean },
})

const GoToTasks = Command.make('cloud/index/GoToTasks', { args: {} }, () =>
	navigate({ to: '/tasks' }).pipe(Effect.as(Component.noop)),
)

// The route's page: a loading animation until the signed-in user has an organization, then a redirect to /tasks.
export const IndexRoute = Html.component({
	name: 'IndexRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ signedIn: Schema.Boolean }),
	message: IndexRouteMessage,
}).make({
	init: () => ({ signedIn: false }),
	update: {
		ChangedSignedIn: ($, { signedIn }) =>
			signedIn ? $.evolve({ signedIn }).run(GoToTasks.make({})) : $.evolve({ signedIn }),
	},
	subscriptions: () => [
		Subscription.make(
			'index-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => !auth.isLoading && Boolean(auth.user) && Boolean(auth.organizationId)),
				Stream.changesWith((left, right) => left === right),
				Stream.map((signedIn) => IndexRouteMessage.ChangedSignedIn({ signedIn })),
			),
		),
	],
	view: (h, model) =>
		model.signedIn
			? h.text('')
			: h.div
					.class('flex items-center justify-center h-full')
					.children(
						SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }),
					),
})
