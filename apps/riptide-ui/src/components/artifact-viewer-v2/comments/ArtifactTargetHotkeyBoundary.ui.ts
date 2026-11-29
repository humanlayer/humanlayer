import { Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES, type HotkeyScope } from '@/hooks/hotkeys/scopes'

// Both hosts are shadowed because sibling effects capture the pre-transition scopes.
const ARTIFACT_HOST_SCOPES = [HOTKEY_SCOPES.ARTIFACT_PANEL, HOTKEY_SCOPES.ARTIFACT_FULLSCREEN] as const

export const ArtifactTargetHotkeyBoundaryProps = Schema.Struct({
	active: Schema.Boolean,
	scope: opaque<HotkeyScope>(),
})

/**
 * Activates the target-scoped Artifact Viewer V2 review hotkey scope only while
 * a review target is live. Draw it as
 * `ArtifactTargetHotkeyBoundary(h, { props: { active, scope }, view: () => children })`.
 */
export const ArtifactTargetHotkeyBoundary = Html.component({
	name: 'ArtifactTargetHotkeyBoundary',
	props: ArtifactTargetHotkeyBoundaryProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	parts: () => ({}),
	subscriptions: ({ props }) => [
		props.active &&
			Subscription.make('review-target-scope', [props.scope], ([scope]) =>
				hotkeyScopeStream({
					scope,
					shadowScopes: ARTIFACT_HOST_SCOPES,
					componentName: `ArtifactViewerV2Review:${scope}`,
				}),
			),
	],
})
