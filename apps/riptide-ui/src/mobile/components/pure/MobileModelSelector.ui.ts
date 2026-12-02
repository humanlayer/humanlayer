import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@humanlayer/ui/components/sheet.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Check } from 'lucide'

export interface MobileModelOption {
	value: string
	label: string
}

export const MobileModelSelectorProps = Schema.Struct({
	open: Schema.Boolean,
	value: Schema.String,
	options: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
})

// `Picked` is the React `onChange`, `RequestedClose` its `onOpenChange(false)`; selecting an option emits both, in that order.
export const MobileModelSelectorEvents = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	RequestedClose: {},
})

const MobileModelSelectorMessage = UiSchema.TaggedEnum({
	ClickedOption: { value: Schema.String },
	RequestedCloseSheet: {},
})

// Bottom-sheet model picker for mobile. The caller owns `open` and `value`; picking an option asks for the pick and for the close.
export const MobileModelSelector = Html.component({
	name: 'MobileModelSelector',
	props: MobileModelSelectorProps,
	model: Schema.Struct({}),
	message: MobileModelSelectorMessage,
	events: MobileModelSelectorEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedOption: ($, { value }) =>
			$.emit(MobileModelSelectorEvents.Picked({ value }), MobileModelSelectorEvents.RequestedClose()),
		RequestedCloseSheet: ($) => $.emit(MobileModelSelectorEvents.RequestedClose()),
	},
	view: (h) => {
		const { open, value, options } = h.props
		return Sheet(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => MobileModelSelectorMessage.RequestedCloseSheet(),
			},
			view: (sheet) =>
				SheetContent(h, sheet, {
					side: 'bottom',
					class: 'h-auto rounded-none border-x-0 border-b-0 px-0 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] [&>button]:hidden',
					children: [
						SheetHeader(h, { class: 'border-b border-border px-4 pb-3 pt-3 text-left' }).children(
							SheetTitle(h, sheet, { class: 'text-sm font-medium text-foreground' }).children(
								'Select Model',
							),
						),
						h.div.class('pt-1').children(
							options.map((option) => {
								const isSelected = value === option.value
								return h.button
									.key(option.value)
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
									.on('click', () =>
										MobileModelSelectorMessage.ClickedOption({ value: option.value }),
									)
									.children(
										h.div.class('min-w-0 truncate text-base font-medium').children(option.label),
										isSelected &&
											Icon(h, 'Check', Check, {
												class: 'h-4 w-4 shrink-0 text-[var(--terminal-accent)]',
											}),
									)
							}),
						),
					],
				}) ?? View.text(''),
		})
	},
})
