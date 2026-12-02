import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

const HotkeyScopeBoundaryProps = Schema.Struct({
	scope: Schema.Literals(Object.values(HOTKEY_SCOPES)),
	isActive: Schema.optional(Schema.Boolean),
	rootScopeDisabled: Schema.optional(Schema.Boolean),
	componentName: Schema.optional(Schema.String),
})

// `HotkeyScopeBoundary(h, { props: { scope, isActive?, rootScopeDisabled?, componentName? }, slots: { children } })`.
// The scope is held for as long as the boundary is active, and the children are drawn as they were, with no wrapper.
export const HotkeyScopeBoundary = Html.component({
	name: 'HotkeyScopeBoundary',
	props: HotkeyScopeBoundaryProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [
		(props.isActive ?? true) &&
			Subscription.make(
				'hotkey-scope',
				[props.scope, props.rootScopeDisabled ?? false, props.componentName ?? null],
				([scope, rootScopeDisabled, componentName]) =>
					hotkeyScopeStream({ scope, rootScopeDisabled, componentName: componentName ?? undefined }),
			),
	],
	view: (h) => h.slots.children,
})
