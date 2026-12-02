import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { ChevronDown, ChevronLeft, WifiOff } from 'lucide'

export const MobileBreadcrumbDetail = Schema.Struct({
	label: Schema.String,
	value: Schema.String,
	mono: Schema.optional(Schema.Boolean),
})

export type MobileBreadcrumbDetail = typeof MobileBreadcrumbDetail.Type

export const MobileBreadcrumbProps = Schema.Struct({
	title: Schema.String,
	isHostOffline: Schema.optional(Schema.Boolean),
	details: Schema.optional(Schema.Array(MobileBreadcrumbDetail)),
	showBackButton: Schema.optional(Schema.Boolean),
	/** Whether the `rightElement` slot has content: the slot's wrapper is drawn only then. */
	hasRightElement: Schema.optional(Schema.Boolean),
})

export const MobileBreadcrumbEvents = UiSchema.TaggedEnum({
	RequestedBack: {},
})

const MobileBreadcrumbMessage = UiSchema.TaggedEnum({
	ClickedBack: {},
	ClickedTitle: {},
})

// Sticky mobile header: optional back button (left), compact tappable title (center) with an optional details panel, and the `rightElement` slot (right).
export const MobileBreadcrumb = Html.component({
	name: 'MobileBreadcrumb',
	props: MobileBreadcrumbProps,
	model: Schema.Struct({ isExpanded: Schema.Boolean }),
	message: MobileBreadcrumbMessage,
	events: MobileBreadcrumbEvents,
	slots: ['rightElement'],
}).make({
	init: () => ({ isExpanded: false }),
	update: {
		ClickedBack: ($) => $.emit(MobileBreadcrumbEvents.RequestedBack()),
		ClickedTitle: ($) => $.evolve({ isExpanded: (isExpanded) => !isExpanded }),
	},
	view: (h, { isExpanded }) => {
		const { title, isHostOffline = false, details, showBackButton = false, hasRightElement = false } = h.props
		const hasDetails = !!details?.length
		const detailsId = h.id('details')
		const titleContent = h.div.class('flex max-w-full min-w-0 items-center justify-center gap-1.5').children(
			h.h1.class('min-w-0 truncate text-sm font-medium leading-5').children(title),
			isHostOffline &&
				h.span
					.class(
						'inline-flex shrink-0 items-center gap-1 text-[10px] font-medium leading-4 text-[var(--terminal-error)]',
					)
					.children(Icon(h, 'WifiOff', WifiOff, { class: 'h-3 w-3' }), 'OFFLINE'),
			hasDetails &&
				Icon(h, 'ChevronDown', ChevronDown, {
					class: `h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${isExpanded ? 'rotate-180' : ''}`,
				}),
		)

		return h.div.class('sticky top-0 z-10 flex shrink-0 flex-col border-b bg-background').children(
			h.div.class('relative flex min-h-12 items-center justify-center px-2 py-1.5').children(
				showBackButton &&
					Button(h, {
						variant: 'ghost',
						size: 'icon',
						class: 'absolute left-2 top-1/2 z-10 size-11 -translate-y-1/2',
					})
						.attr('aria-label', 'Go back')
						.on('click', MobileBreadcrumbMessage.ClickedBack())
						.children(Icon(h, 'ChevronLeft', ChevronLeft, { class: 'h-5 w-5' })),
				h.div
					.class('flex min-w-0 flex-1 items-center justify-center px-12')
					.children(
						hasDetails
							? h.button
									.attr('type', 'button')
									.class(
										'flex min-h-11 w-full max-w-full min-w-0 appearance-none items-center justify-center border-0 bg-transparent p-0 text-center text-inherit',
									)
									.attr('aria-expanded', String(isExpanded))
									.attr('aria-controls', detailsId)
									.on('click', MobileBreadcrumbMessage.ClickedTitle())
									.children(titleContent)
							: h.div
									.class(
										'flex min-h-11 w-full max-w-full min-w-0 items-center justify-center text-center',
									)
									.children(titleContent),
					),
				hasRightElement &&
					h.div
						.class('absolute right-2 top-1/2 z-10 flex -translate-y-1/2 items-center')
						.children(h.slots.rightElement),
			),
			hasDetails &&
				isExpanded &&
				h.div
					.attr('id', detailsId)
					.class('border-t border-border/60 px-4 py-2')
					.children(
						details.map((detail) =>
							h.div
								.key(`${detail.label}:${detail.value}`)
								.class('py-1')
								.children(
									h.div.class('text-xs leading-4 text-muted-foreground').children(detail.label),
									h.div
										.class(
											`text-xs leading-4 text-foreground ${detail.mono ? 'break-all font-mono' : 'break-words'}`,
										)
										.children(detail.value),
								),
						),
					),
		)
	},
})
