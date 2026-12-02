import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMarkdownFile } from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'

import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

export const ArtifactViewerVersionToggleProps = Schema.Struct({
	artifactId: Schema.String,
	fileName: Schema.optional(Schema.NullOr(Schema.String)),
	class: Schema.optional(Schema.String),
})

const ArtifactViewerVersionToggleMessage = UiSchema.TaggedEnum({
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ClickedToggleVersion: {},
})

const forceLegacyViewerOf = (artifactId: string) =>
	!!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId]

const ToggleArtifactViewerVersion = Command.make(
	'cloud/artifactViewer/ToggleArtifactViewerVersion',
	{ args: { artifactId: Schema.String, forceLegacyViewer: Schema.Boolean } },
	({ artifactId, forceLegacyViewer }) =>
		Effect.sync(() => {
			useArtifactViewerStore.getState().setForceLegacyViewer(artifactId, !forceLegacyViewer)
			return Component.noop
		}),
)

// Offers the V1/V2 switch for markdown files only; `ArtifactViewerVersionToggle(h, { props: { artifactId, fileName, class? } })`.
export const ArtifactViewerVersionToggle = Html.component({
	name: 'ArtifactViewerVersionToggle',
	props: ArtifactViewerVersionToggleProps,
	model: Schema.Struct({ forceLegacyViewer: Schema.Boolean }),
	message: ArtifactViewerVersionToggleMessage,
}).make({
	init: ({ props }) => ({ forceLegacyViewer: forceLegacyViewerOf(props.artifactId) }),
	update: {
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ClickedToggleVersion: ($) =>
			$.run(
				ToggleArtifactViewerVersion.make({
					artifactId: $.props.artifactId,
					forceLegacyViewer: $.model.forceLegacyViewer,
				}),
			),
	},
	subscriptions: ({ props }) => [
		Subscription.make('ArtifactViewerVersionToggle.forceLegacyViewer', [props.artifactId], ([artifactId]) =>
			zustandStream(useArtifactViewerStore, (state) => !!state.forceLegacyViewerByArtifactId[artifactId]).pipe(
				Stream.map((forceLegacyViewer) =>
					ArtifactViewerVersionToggleMessage.ChangedForceLegacyViewer({ forceLegacyViewer }),
				),
			),
		),
	],
	view: (h, model) => {
		if (!isMarkdownFile(h.props.fileName ?? '')) {
			return View.text('')
		}
		const targetVersion = model.forceLegacyViewer ? 'V2' : 'V1'
		const label = model.forceLegacyViewer ? 'Use Artifact Viewer V2' : 'Use Artifact Viewer V1 for legacy comments'
		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, {
						variant: 'ghost',
						size: 'sm',
						class: cn('h-6 min-w-6 px-1.5 font-mono text-[10px]', h.props.class),
					})
						.on('click', () => ArtifactViewerVersionToggleMessage.ClickedToggleVersion())
						.attr('aria-label', label),
				).children(targetVersion, TooltipContent(h, tooltip, { children: [label] })),
		})
	},
})
