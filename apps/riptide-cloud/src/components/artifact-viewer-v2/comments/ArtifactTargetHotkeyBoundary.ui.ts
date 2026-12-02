import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export const ArtifactTargetHotkeyBoundaryProps = Schema.Struct({
	active: Schema.Boolean,
})

/**
 * Activates the target-scoped Artifact Viewer V2 review hotkey scope only while a review target is live.
 * Draw it as `ArtifactTargetHotkeyBoundary(h, { props: { active }, slots: { children } })`; the children are drawn as they
 * were, with no wrapper.
 */
export const ArtifactTargetHotkeyBoundary = Html.component({
	name: 'ArtifactTargetHotkeyBoundary',
	props: ArtifactTargetHotkeyBoundaryProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [
		props.active &&
			Subscription.make(
				'review-target-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.ARTIFACT_V2_REVIEW,
					componentName: 'ArtifactViewerV2Review',
				}),
			),
	],
	view: (h) => h.slots.children,
})
