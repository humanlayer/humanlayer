import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@humanlayer/ui/components/sheet.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Check } from 'lucide'

export const MobileHostOption = Schema.Struct({
	key: Schema.String,
	value: Schema.String,
	label: Schema.String,
})

export const MobileHostSelectorProps = Schema.Struct({
	open: Schema.Boolean,
	value: Schema.String,
	options: Schema.Array(MobileHostOption),
})

// `onChange(next)` then `onOpenChange(false)` is `Picked` followed by `RequestedClose`; a dismissal is `RequestedClose` alone.
export const MobileHostSelectorEvents = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	RequestedClose: {},
})

const MobileHostSelectorMessage = UiSchema.TaggedEnum({
	ClickedHost: { value: Schema.String },
	RequestedCloseSheet: {},
})

// Bottom-sheet host picker. The caller owns `open`, `value` and `options`.
export const MobileHostSelector = Html.component({
	name: 'MobileHostSelector',
	props: MobileHostSelectorProps,
	model: Schema.Struct({}),
	message: MobileHostSelectorMessage,
	events: MobileHostSelectorEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedHost: ($, { value }) =>
			$.emit(MobileHostSelectorEvents.Picked({ value }), MobileHostSelectorEvents.RequestedClose()),
		RequestedCloseSheet: ($) => $.emit(MobileHostSelectorEvents.RequestedClose()),
	},
	view: (h) => {
		const { open, value, options } = h.props
		return Sheet(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => MobileHostSelectorMessage.RequestedCloseSheet(),
			},
			view: (sheet) =>
				SheetContent(h, sheet, {
					side: 'bottom',
					class: 'h-auto rounded-none border-x-0 border-b-0 px-0 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] [&>button]:hidden',
					children: [
						SheetHeader(h, { class: 'border-b border-border px-4 pb-3 pt-3 text-left' }).children(
							SheetTitle(h, sheet, { class: 'text-sm font-medium text-foreground' }).children(
								'Select Host',
							),
						),
						h.div.class('pt-1').children(
							options.map((option) => {
								const isSelected = value === option.value
								return h.button
									.key(option.key)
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
									.on('click', MobileHostSelectorMessage.ClickedHost({ value: option.value }))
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
				}) ?? h.text(''),
		})
	},
})
