import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { navigate } from '@/effect-ui/router.ui'

export const DeepLinkArtifactApplierProps = Schema.Struct({
	artifactId: Schema.String,
	commentId: Schema.optional(Schema.String),
	fullscreen: Schema.optional(Schema.Boolean),
})

export const DeepLinkArtifactApplierEvents = UiSchema.TaggedEnum({
	Applied: {
		artifactId: Schema.String,
		commentId: Schema.optional(Schema.String),
		fullscreen: Schema.optional(Schema.Boolean),
	},
})

// Consumes the one-shot fullscreen flag while leaving the settled artifact selection in the URL.
const ConsumeFullscreenFlag = Command.make('app/deep-link-artifact/ConsumeFullscreenFlag', { args: {} }, () =>
	navigate({
		to: '.',
		// SAFETY: the route's search type is not known here, as with the hook's `useNavigate()` without a route.
		search: ((previous: Record<string, unknown>) => ({ ...previous, fullscreen: undefined })) as never,
		replace: true,
		resetScroll: false,
	}).pipe(Effect.as(Component.noop)),
)

// Draw it with `key={artifactId:commentId:fullscreen}` semantics: a new key mounts it again, which reports `Applied` once
// and drops the `fullscreen` search param. Draws nothing.
export const DeepLinkArtifactApplier = Html.component({
	name: 'DeepLinkArtifactApplier',
	props: DeepLinkArtifactApplierProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	events: DeepLinkArtifactApplierEvents,
}).make({
	init: ($) =>
		$.set({})
			.emit(
				DeepLinkArtifactApplierEvents.Applied({
					artifactId: $.props.artifactId,
					commentId: $.props.commentId,
					fullscreen: $.props.fullscreen,
				}),
			)
			.run(ConsumeFullscreenFlag.make({})),
	update: {},
	view: (h) => h.text(''),
})
