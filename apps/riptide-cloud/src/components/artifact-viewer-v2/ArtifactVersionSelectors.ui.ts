import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { getArtifactVersionDiffLineCounts } from '@humanlayer/ui/artifact-viewer-v2'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ArrowLeft } from 'lucide'

import type { ArtifactVersionDiffView, ArtifactVersionOption } from './useArtifactVersions.ui'

// The data half of the hook's view: the callbacks arrive as `onSourceChange` / `onDestinationChange` inputs.
export type ArtifactVersionsState = Pick<
	ArtifactVersionDiffView,
	'options' | 'sourceId' | 'destinationId' | 'sourceLabel' | 'destinationLabel' | 'sourceText' | 'destinationText'
>

export const compactVersionLabel = (label: string) => label.replace(/^Version\s+/i, 'V')

export const formatVersionTimestamp = (value: number) =>
	new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
	}).format(new Date(value))

const SOURCE_TRIGGER_CLASS =
	'min-w-0 flex-[2] border-transparent bg-muted/50 px-2.5 text-xs shadow-none hover:bg-muted/70 [&_svg]:hidden @[360px]:[&_svg]:block @[580px]:max-w-32 @[580px]:flex-none'

const DESTINATION_TRIGGER_CLASS =
	'min-w-0 flex-[3] border-transparent bg-muted/50 px-2.5 text-xs shadow-none hover:bg-muted/70 [&_svg]:hidden @[360px]:[&_svg]:block @[580px]:max-w-32 @[580px]:flex-none'

const ITEM_CLASS =
	'py-2 pr-8 focus:bg-primary/10 focus:text-foreground data-[state=checked]:bg-primary/10 data-[state=checked]:text-foreground [&>span:last-child]:w-full'

const VersionOptionRow = <Msg>(h: Html.H<Msg>, option: ArtifactVersionOption) =>
	h.div
		.class('grid min-w-0 flex-1 gap-1 py-0.5')
		.children(
			h.div
				.class('flex min-w-0 items-center justify-between gap-4')
				.children(
					h.div
						.class('flex min-w-0 items-center gap-2')
						.children(
							h.span.class('truncate font-medium text-foreground').children(option.label),
							option.id === 'latest'
								? h.span
										.class(
											'shrink-0 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary',
										)
										.children('Current')
								: null,
						),
					h.span
						.class('flex shrink-0 items-center gap-1.5 font-mono text-[11px]')
						.children(
							h.span.class('text-[var(--terminal-success)]').children(`+${option.addedLines}`),
							h.span.class('text-destructive').children(`-${option.removedLines}`),
						),
				),
			h.div
				.class('flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground')
				.children(
					h.time
						.class('shrink-0')
						.attr('datetime', new Date(option.createdAt).toISOString())
						.children(formatVersionTimestamp(option.createdAt)),
					h.span.attr('aria-hidden', 'true').children('·'),
					h.span.class('truncate').children(option.createdBy),
				),
		)

const sourceValueLabel = (model: ArtifactVersionsState) => {
	if (model.sourceId === null) {
		return null
	}
	return model.sourceLabel ? compactVersionLabel(model.sourceLabel) : 'Source'
}

export interface ArtifactVersionSelectorsInput<Msg> {
	readonly model: ArtifactVersionsState
	readonly showLineCounts?: boolean | undefined
	readonly onSourceChange: (id: string) => Msg
	readonly onDestinationChange: (id: string) => Msg
}

// Both Selects draw into one parent: the first owner's closure returns that parent, and the second's returns a `display: contents` element (the kit makes a closure return one node).
const popupAndTrigger = <Msg>(
	h: Html.H<Msg>,
	select: Parameters<typeof SelectContent>[1],
	input: {
		readonly options: readonly ArtifactVersionOption[]
		readonly triggerClass: string
		readonly ariaLabel: string
		// Radix shows the placeholder, which is empty here, instead of the children while no value is picked.
		readonly valueLabel: string | null
	},
) => [
	SelectContent(h, select, {
		class: 'w-72',
		children: input.options.map((option) =>
			SelectItem(h, select, { value: option.id, class: ITEM_CLASS, children: [VersionOptionRow(h, option)] }),
		),
	}),
	SelectTrigger(h, select, {
		size: 'sm',
		class: input.triggerClass,
		children: [SelectValue(h, select).children(input.valueLabel ?? [])],
	}).attr('aria-label', input.ariaLabel),
]

// The two version pickers, the arrow between them and, with `showLineCounts`, the diff's line counts.
// `ArtifactVersionSelectors(h, { model, showLineCounts?, onSourceChange: (id) => msg, onDestinationChange: (id) => msg })`. Draws nothing while there are no options.
export const ArtifactVersionSelectors = <Msg>(h: Html.H<Msg>, input: ArtifactVersionSelectorsInput<NoInfer<Msg>>) => {
	const { model } = input
	if (model.options.length === 0) {
		return h.text('')
	}
	const lineCounts =
		input.showLineCounts === true &&
		model.sourceLabel &&
		model.sourceText !== null &&
		model.destinationText !== null
			? getArtifactVersionDiffLineCounts({
					sourceLabel: model.sourceLabel,
					sourceText: model.sourceText,
					destinationLabel: model.destinationLabel,
					destinationText: model.destinationText,
				})
			: null
	const items = model.options.map((option) => ({ value: option.id, label: option.label }))

	return Select(h, {
		key: 'source',
		// A blank placeholder makes the select highlight its first item on a pointer open, as Radix focused it with no value.
		props: { items, value: model.sourceId ?? '', placeholder: model.sourceId === null ? ' ' : undefined },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => input.onSourceChange(value),
		},
		view: (source) =>
			h.div
				.class('flex w-full min-w-0 items-center gap-2')
				.attr('aria-label', 'Artifact versions')
				.children(
					popupAndTrigger(h, source, {
						options: model.options,
						triggerClass: SOURCE_TRIGGER_CLASS,
						ariaLabel: 'Source version',
						valueLabel: sourceValueLabel(model),
					}),
					Icon(h, 'ArrowLeft', ArrowLeft, { class: 'size-3.5 shrink-0 text-muted-foreground/70' }),
					Select(h, {
						key: 'destination',
						props: { items, value: model.destinationId },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) => input.onDestinationChange(value),
						},
						view: (destination) =>
							h.div.class('contents').children(
								popupAndTrigger(h, destination, {
									options: model.options,
									triggerClass: DESTINATION_TRIGGER_CLASS,
									ariaLabel: 'Destination version',
									valueLabel: compactVersionLabel(model.destinationLabel),
								}),
							),
					}),
					lineCounts
						? h.span
								.class('flex shrink-0 items-center gap-1.5 font-mono text-[11px]')
								.attr(
									'aria-label',
									`${lineCounts.additions} additions, ${lineCounts.deletions} deletions`,
								)
								.children(
									h.span.class('text-[var(--terminal-success)]').children(`+${lineCounts.additions}`),
									h.span.class('text-destructive').children(`-${lineCounts.deletions}`),
								)
						: null,
				),
	})
}

const ArtifactVersionSelectorsRootMessage = UiSchema.TaggedEnum({
	PickedSourceSelect: { id: Schema.String },
	PickedDestinationSelect: { id: Schema.String },
})

export const ArtifactVersionSelectorsRootEvents = UiSchema.TaggedEnum({
	PickedSource: { id: Schema.String },
	PickedDestination: { id: Schema.String },
})

// The root form: `ArtifactVersionSelectors` over props, reporting the picked ids.
export const ArtifactVersionSelectorsRoot = Html.component({
	name: 'ArtifactVersionSelectorsRoot',
	props: Schema.Struct({
		model: opaque<ArtifactVersionsState>(),
		showLineCounts: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: ArtifactVersionSelectorsRootMessage,
	events: ArtifactVersionSelectorsRootEvents,
}).make({
	init: () => ({}),
	update: {
		PickedSourceSelect: ($, { id }) => $.emit(ArtifactVersionSelectorsRootEvents.PickedSource({ id })),
		PickedDestinationSelect: ($, { id }) => $.emit(ArtifactVersionSelectorsRootEvents.PickedDestination({ id })),
	},
	view: (h) =>
		ArtifactVersionSelectors(h, {
			model: h.props.model,
			showLineCounts: h.props.showLineCounts,
			onSourceChange: (id) => ArtifactVersionSelectorsRootMessage.PickedSourceSelect({ id }),
			onDestinationChange: (id) => ArtifactVersionSelectorsRootMessage.PickedDestinationSelect({ id }),
		}),
})
