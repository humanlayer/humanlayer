import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@humanlayer/ui/components/sheet.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Check } from 'lucide'

export const MobileEffortSelectorProps = Schema.Struct({
	open: Schema.Boolean,
	/** Currently selected effort level (null = none selected). */
	value: Schema.NullOr(Schema.String),
	/** Supported effort levels for the current model. */
	levels: Schema.Array(Schema.String),
})

// `onChange(next)` then `onOpenChange(false)` is `Picked` followed by `RequestedClose`; a dismissal is `RequestedClose` alone.
export const MobileEffortSelectorEvents = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	RequestedClose: {},
})

const MobileEffortSelectorMessage = UiSchema.TaggedEnum({
	ClickedLevel: { value: Schema.String },
	RequestedCloseSheet: {},
})

// Bottom-sheet effort picker. The caller owns `open`, `value` and `levels`.
export const MobileEffortSelector = Html.component({
	name: 'MobileEffortSelector',
	props: MobileEffortSelectorProps,
	model: Schema.Struct({}),
	message: MobileEffortSelectorMessage,
	events: MobileEffortSelectorEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedLevel: ($, { value }) =>
			$.emit(MobileEffortSelectorEvents.Picked({ value }), MobileEffortSelectorEvents.RequestedClose()),
		RequestedCloseSheet: ($) => $.emit(MobileEffortSelectorEvents.RequestedClose()),
	},
	view: (h) => {
		const { open, value, levels } = h.props
		return Sheet(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => MobileEffortSelectorMessage.RequestedCloseSheet(),
			},
			view: (sheet) =>
				SheetContent(h, sheet, {
					side: 'bottom',
					class: 'h-auto rounded-none border-x-0 border-b-0 px-0 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] [&>button]:hidden',
					children: [
						SheetHeader(h, { class: 'border-b border-border px-4 pb-3 pt-3 text-left' }).children(
							SheetTitle(h, sheet, { class: 'text-sm font-medium text-foreground' }).children(
								'Reasoning Effort',
							),
						),
						h.div.class('pt-1').children(
							levels.map((level) => {
								const isSelected = value === level
								return h.button
									.key(level)
									.attr('type', 'button')
									.class(
										cn(
											'w-full border-l-2 px-4 py-3 text-left transition-colors',
											'flex items-center justify-between gap-3 hover:bg-muted/30 active:bg-muted/50',
											isSelected
												? 'border-[var(--terminal-accent)] bg-[var(--terminal-accent)]/6'
												: 'border-transparent',
										),
									)
									.on('click', MobileEffortSelectorMessage.ClickedLevel({ value: level }))
									.children(
										h.div.class('min-w-0 truncate text-base font-medium uppercase').children(level),
										isSelected &&
											Icon(h, 'Check', Check, {
												class: 'h-4 w-4 shrink-0 text-[var(--terminal-accent)]',
											}),
									)
							}),
						),
					],
				}) ?? h.text(''),
		})
	},
})
