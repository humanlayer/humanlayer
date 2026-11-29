import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { DropdownMenuItem, type DropdownMenuParts } from '@humanlayer/ui/components/dropdown-menu.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'

import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

export interface ArtifactViewerVersionAction {
	readonly targetVersion: 'V1' | 'V2'
	readonly label: string
}

// The pure half of `useArtifactViewerVersionAction`: what the toggle offers for the store's flag.
export const artifactViewerVersionActionOf = (
	forceLegacyViewer: boolean,
	canSwitchVersion: boolean,
): ArtifactViewerVersionAction | null => {
	if (!canSwitchVersion) {
		return null
	}
	return forceLegacyViewer
		? { targetVersion: 'V2', label: 'Use Artifact Viewer V2' }
		: { targetVersion: 'V1', label: 'Use Artifact Viewer V1 for legacy comments' }
}

const forceLegacyViewerOf = (artifactId: string) =>
	!!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId]

// The hook's store read as a Stream, for a Subscription keyed on `artifactId`.
export const forceLegacyViewerStream = (artifactId: string) =>
	zustandStream(useArtifactViewerStore, (state) => !!state.forceLegacyViewerByArtifactId[artifactId])

// The action's `toggle`: call it inside a Command, with the flag the view last showed.
export const toggleArtifactViewerVersion = (artifactId: string, forceLegacyViewer: boolean) => {
	useArtifactViewerStore.getState().setForceLegacyViewer(artifactId, !forceLegacyViewer)
}

// `ArtifactViewerVersionButton(h, { action, onToggle: () => msg, class? })`; give each one drawn twice under one parent its own `key`.
export const ArtifactViewerVersionButton = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly action: ArtifactViewerVersionAction
		readonly class?: string | undefined
		readonly onToggle: () => NoInfer<Msg> | undefined
	},
) =>
	Tooltip(h, {
		key: input.key,
		props: {},
		view: (tooltip) =>
			TooltipTrigger(
				tooltip,
				Button(h, {
					variant: 'ghost',
					size: 'sm',
					class: cn('h-6 min-w-6 px-1.5 font-mono text-[10px]', input.class),
				})
					.on('click', () => input.onToggle())
					.attr('aria-label', input.action.label),
			).children(input.action.targetVersion, TooltipContent(h, tooltip, { children: [input.action.label] })),
	})

// Inside a `DropdownMenu` owner: list `value` in the owner's `items` and switch on it in its `Picked` handler.
export const ArtifactViewerVersionMenuItem = <Msg>(
	h: Html.H<Msg>,
	menu: DropdownMenuParts,
	input: { readonly value: string; readonly action: ArtifactViewerVersionAction },
) => DropdownMenuItem(h, menu, { value: input.value, children: [input.action.label] })

export const ArtifactViewerVersionToggleProps = Schema.Struct({
	artifactId: Schema.String,
	canSwitchVersion: Schema.Boolean,
	class: Schema.optional(Schema.String),
})

const ArtifactViewerVersionToggleMessage = UiSchema.TaggedEnum({
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ClickedToggleVersion: {},
})

const ToggleArtifactViewerVersion = Command.make(
	'app/artifactViewer/ToggleArtifactViewerVersion',
	{ args: { artifactId: Schema.String, forceLegacyViewer: Schema.Boolean } },
	({ artifactId, forceLegacyViewer }) =>
		Effect.sync(() => {
			toggleArtifactViewerVersion(artifactId, forceLegacyViewer)
			return Component.noop
		}),
)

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
			forceLegacyViewerStream(artifactId).pipe(
				Stream.map((forceLegacyViewer) =>
					ArtifactViewerVersionToggleMessage.ChangedForceLegacyViewer({ forceLegacyViewer }),
				),
			),
		),
	],
	view: (h, model) => {
		const action = artifactViewerVersionActionOf(model.forceLegacyViewer, h.props.canSwitchVersion)
		return action === null
			? View.text('')
			: ArtifactViewerVersionButton(h, {
					action,
					class: h.props.class,
					onToggle: () => ArtifactViewerVersionToggleMessage.ClickedToggleVersion(),
				})
	},
})
