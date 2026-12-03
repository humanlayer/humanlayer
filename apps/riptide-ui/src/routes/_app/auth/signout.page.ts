import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/runtime/bridge'
import { Effect, Schema } from 'effect'

import { AuthBridge } from '@/app/bridge-keys'

const SignOut = Command.make('app/auth/SignOut', { args: {} }, () =>
	Effect.sync(() => {
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
	}).pipe(Effect.as(Component.noop)),
)

// Signs out as soon as it appears and draws nothing.
export const SignoutPage = Html.component({
	name: 'SignoutPage',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}).run(SignOut.make({})),
	update: ($) => $.model,
	view: (h) => h.text(''),
})
