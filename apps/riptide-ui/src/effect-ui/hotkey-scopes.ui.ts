import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { announceBridge, stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'

import {
	disabled,
	enabled,
	INITIALLY_ACTIVE_SCOPES,
	toggled,
} from '@/components/shared-artifact/SharedArtifactProviders.ui'

import { HotkeyScopesBridge } from './bridge-keys'

export const HotkeyScopesProviderMessage = UiSchema.TaggedEnum({
	RequestedEnableScope: { scope: Schema.String },
	RequestedDisableScope: { scope: Schema.String },
	RequestedToggleScope: { scope: Schema.String },
})

type Request = typeof HotkeyScopesProviderMessage.Type

// What `useHotkeysScopeContext()` returned: the scopes and the three ways to change them. A change is a request the
// provider applies in order, as the React provider's state updates were.
const publishScopes = (activeScopes: ReadonlyArray<string>, requests: Queue.Queue<Request>) => {
	stageBridge(HotkeyScopesBridge, {
		activeScopes: [...activeScopes],
		enableScope: (scope) => {
			Queue.offerUnsafe(requests, HotkeyScopesProviderMessage.RequestedEnableScope({ scope }))
		},
		disableScope: (scope) => {
			Queue.offerUnsafe(requests, HotkeyScopesProviderMessage.RequestedDisableScope({ scope }))
		},
		toggleScope: (scope) => {
			Queue.offerUnsafe(requests, HotkeyScopesProviderMessage.RequestedToggleScope({ scope }))
		},
	})
	announceBridge()
}

type Model = { readonly activeScopes: ReadonlyArray<string>; readonly requests: Queue.Queue<Request> }

// The rules return the same array when nothing changes: nothing is published then.
export const settleScopes = (model: Model, activeScopes: ReadonlyArray<string>): Model => {
	if (activeScopes === model.activeScopes) {
		return model
	}
	publishScopes(activeScopes, model.requests)
	return { ...model, activeScopes }
}

/**
 * The owner of the hotkey scopes `HotkeysProvider` owned (`initiallyActiveScopes` of `['*', '.']`, with its exact
 * `enableScope`, `disableScope` and `toggleScope` rules). It publishes them into `HotkeyScopesBridge`, first in `init`,
 * then in the update that changes them. Draw it where the provider sat:
 * `HotkeyScopesProvider(h, { props: {}, view: () => children })`.
 */
export const HotkeyScopesProvider = Html.component({
	name: 'HotkeyScopesProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({ activeScopes: Schema.Array(Schema.String), requests: opaque<Queue.Queue<Request>>() }),
	message: HotkeyScopesProviderMessage,
	shares: { value: ({ model }) => ({ activeScopes: model.activeScopes }) },
	restore: false,
}).make({
	init: ($) => {
		const requests = Effect.runSync(Queue.unbounded<Request>())
		publishScopes(INITIALLY_ACTIVE_SCOPES, requests)
		return $.set({ activeScopes: INITIALLY_ACTIVE_SCOPES, requests })
	},
	update: {
		RequestedEnableScope: ($, { scope }) => settleScopes($.model, enabled($.model.activeScopes, scope)),
		RequestedDisableScope: ($, { scope }) => settleScopes($.model, disabled($.model.activeScopes, scope)),
		RequestedToggleScope: ($, { scope }) => settleScopes($.model, toggled($.model.activeScopes, scope)),
	},
	subscriptions: ({ model }) => [Subscription.make('requests', Stream.fromQueue(model.requests))],
})
