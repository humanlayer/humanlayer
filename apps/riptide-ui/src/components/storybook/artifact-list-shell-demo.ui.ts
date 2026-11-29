import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ChevronDown } from 'lucide'

import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { ArtifactsListPure } from '../ArtifactsListPure.ui'

type PopoverOf = Parameters<typeof PopoverTrigger>[0]

const selectedNameOf = (artifacts: readonly SessionArtifact[], selectedArtifactId: string | null): string =>
	artifacts
		.find((a) => a.id === selectedArtifactId)
		?.path.split('/')
		.pop() ?? 'Artifacts'

// The popover's content and its trigger, in the order the parent draws them: the popup immediately before its trigger.
// The Radix root drew no element of its own, so the parent encloses both (the demo's flex column, or the shell's own root).
const shellNodes = <Msg>(
	h: Html.H<Msg>,
	popover: PopoverOf,
	input: {
		readonly artifacts: readonly SessionArtifact[]
		readonly selectedArtifactId: string | null
		readonly onArtifactClick: (id: string) => Msg
		readonly triggerId: string
	},
) =>
	[
		PopoverContent(h, popover, {
			class: 'p-2 w-80 max-h-96 overflow-y-auto',
			children: [
				ArtifactsListPure(h, {
					artifacts: input.artifacts,
					onArtifactClick: input.onArtifactClick,
					commentCounts: {},
				}),
			],
		}),
		PopoverTrigger(
			popover,
			Button(h, { variant: 'outline', class: 'justify-between gap-2 font-mono text-xs' })
				.attr('id', input.triggerId)
				.children(
					selectedNameOf(input.artifacts, input.selectedArtifactId),
					h.span
						.class('flex items-center gap-1.5')
						.children(
							KeyboardShortcut(h, { size: 'xs' }).children('⇧+A'),
							Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3 w-3' }),
						),
				),
		),
	] as const

const POPOVER_PROPS = { align: 'start', sideOffset: 4 } as const

export const ArtifactListPopoverShellProps = Schema.Struct({
	artifacts: opaque<readonly SessionArtifact[]>(),
	selectedArtifactId: Schema.NullOr(Schema.String),
})

export const ArtifactListPopoverShellEvents = UiSchema.TaggedEnum({
	PickedArtifact: { id: Schema.String },
})

const ArtifactListPopoverShellMessage = UiSchema.TaggedEnum({
	ChangedOpenPopover: { open: Schema.Boolean },
	ClickedArtifact: { id: Schema.String },
})

// The popover shell on its own. Radix drew no element for the popover root, so a standalone component needs the one
// `contents` element to hold the popup and its trigger; the demo below draws them directly in its own flex column.
export const ArtifactListPopoverShell = Html.component({
	name: 'ArtifactListPopoverShell',
	props: ArtifactListPopoverShellProps,
	model: Schema.Struct({ open: Schema.Boolean, triggerId: Schema.String }),
	message: ArtifactListPopoverShellMessage,
	events: ArtifactListPopoverShellEvents,
}).make({
	// The kit places the popup against a trigger by id: without an explicit one it can land at the top-left corner.
	init: () => ({ open: false, triggerId: `artifact-list-shell-${crypto.randomUUID()}` }),
	update: {
		ChangedOpenPopover: ($, { open }) => $.evolve({ open }),
		ClickedArtifact: ($, { id }) =>
			$.evolve({ open: false }).emit(ArtifactListPopoverShellEvents.PickedArtifact({ id })),
	},
	view: (h, model) =>
		Popover(h, {
			props: { ...POPOVER_PROPS, open: model.open, triggerId: model.triggerId },
			onEmit: { ChangedOpen: ({ open }) => ArtifactListPopoverShellMessage.ChangedOpenPopover({ open }) },
			view: (popover) =>
				h.div.class('contents').children(
					...shellNodes(h, popover, {
						artifacts: h.props.artifacts,
						selectedArtifactId: h.props.selectedArtifactId,
						onArtifactClick: (id) => ArtifactListPopoverShellMessage.ClickedArtifact({ id }),
						triggerId: model.triggerId,
					}),
				),
		}),
})

export const ArtifactListPopoverShellDemoProps = Schema.Struct({
	artifacts: opaque<readonly SessionArtifact[]>(),
})

const ArtifactListPopoverShellDemoMessage = UiSchema.TaggedEnum({
	ChangedOpenPopover: { open: Schema.Boolean },
	ClickedArtifact: { id: Schema.String },
})

export const ArtifactListPopoverShellDemo = Html.component({
	name: 'ArtifactListPopoverShellDemo',
	props: ArtifactListPopoverShellDemoProps,
	model: Schema.Struct({
		selectedArtifactId: Schema.NullOr(Schema.String),
		open: Schema.Boolean,
		triggerId: Schema.String,
	}),
	message: ArtifactListPopoverShellDemoMessage,
}).make({
	init: ($) => ({
		selectedArtifactId: $.props.artifacts[0]?.id ?? null,
		open: false,
		triggerId: `artifact-list-shell-demo-${crypto.randomUUID()}`,
	}),
	update: {
		ChangedOpenPopover: ($, { open }) => $.evolve({ open }),
		ClickedArtifact: ($, { id }) => $.evolve({ selectedArtifactId: id, open: false }),
	},
	view: (h, model) => {
		const { artifacts } = h.props
		const selected = model.selectedArtifactId
			? (artifacts.find((a) => a.id === model.selectedArtifactId)?.path ?? 'unknown')
			: 'none'
		return Popover(h, {
			props: { ...POPOVER_PROPS, open: model.open, triggerId: model.triggerId },
			onEmit: { ChangedOpen: ({ open }) => ArtifactListPopoverShellDemoMessage.ChangedOpenPopover({ open }) },
			view: (popover) =>
				h.div.class('flex flex-col gap-4').children(
					...shellNodes(h, popover, {
						artifacts,
						selectedArtifactId: model.selectedArtifactId,
						onArtifactClick: (id) => ArtifactListPopoverShellDemoMessage.ClickedArtifact({ id }),
						triggerId: model.triggerId,
					}),
					h.div.class('text-xs text-muted-foreground border-t pt-2').children(`Selected: ${selected}`),
				),
		})
	},
})
