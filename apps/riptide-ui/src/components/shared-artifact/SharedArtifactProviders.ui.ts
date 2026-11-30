import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

// What `HotkeysProvider` started with in the React version.
export const INITIALLY_ACTIVE_SCOPES: ReadonlyArray<string> = ['*', '.']

export const SharedArtifactProvidersMessage = UiSchema.TaggedEnum({
	RequestedEnableScope: { scope: Schema.String },
	RequestedDisableScope: { scope: Schema.String },
	RequestedToggleScope: { scope: Schema.String },
})

const unique = (scopes: ReadonlyArray<string>): ReadonlyArray<string> => Array.from(new Set(scopes))

// `enableScope` of `HotkeysProvider`: from the wildcard alone the scope replaces it, else it joins the others.
export const enabled = (scopes: ReadonlyArray<string>, scope: string): ReadonlyArray<string> => {
	const next = scopes.includes('*') ? [scope] : unique([...scopes, scope])
	return next.length === scopes.length && next.every((item, index) => item === scopes[index]) ? scopes : next
}

export const disabled = (scopes: ReadonlyArray<string>, scope: string): ReadonlyArray<string> =>
	scopes.includes(scope) ? scopes.filter((item) => item !== scope) : scopes

export const toggled = (scopes: ReadonlyArray<string>, scope: string): ReadonlyArray<string> => {
	if (scopes.includes(scope)) {
		return scopes.filter((item) => item !== scope)
	}
	return scopes.includes('*') ? [scope] : unique([...scopes, scope])
}

/**
 * The root of a shared artifact page: it owns the hotkey scopes `HotkeysProvider` owned (`initiallyActiveScopes` of `['*', '.']`)
 * and shares them with every component below. The React provider's `PublishAppBridge` does not move here: the ported hotkey
 * Streams still read the scopes from the bridge the React root publishes.
 * Draw it as `SharedArtifactProviders(h, { props: {}, view: () => children })`. A reader lists
 * `reads: { hotkeyScopes: SharedArtifactProviders }` and reads `h.reads.hotkeyScopes.activeScopes`. It changes them with
 * `$.send(SharedArtifactProviders, SharedArtifactProvidersMessage.RequestedEnableScope({ scope }))` (also
 * `RequestedDisableScope` and `RequestedToggleScope`).
 */
export const SharedArtifactProviders = Html.component({
	name: 'SharedArtifactProviders',
	props: Schema.Struct({}),
	model: Schema.Struct({ activeScopes: Schema.Array(Schema.String) }),
	message: SharedArtifactProvidersMessage,
	shares: {
		value: ({ model }) => ({ activeScopes: model.activeScopes }),
		receives: ['RequestedEnableScope', 'RequestedDisableScope', 'RequestedToggleScope'],
	},
	restore: false,
}).make({
	init: ($) => $.set({ activeScopes: INITIALLY_ACTIVE_SCOPES }),
	update: {
		RequestedEnableScope: ($, { scope }) => $.evolve({ activeScopes: (scopes) => enabled(scopes, scope) }),
		RequestedDisableScope: ($, { scope }) => $.evolve({ activeScopes: (scopes) => disabled(scopes, scope) }),
		RequestedToggleScope: ($, { scope }) => $.evolve({ activeScopes: (scopes) => toggled(scopes, scope) }),
	},
})
