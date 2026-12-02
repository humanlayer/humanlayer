import type { Html } from '@effect/ui/html'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Info } from 'lucide'

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// The ⓘ next to a chart title. The popup is drawn in place before the trigger, so the trigger's parent element is passed in
// (React drew the trigger straight into the header row): `ChartInfoPopover(h, { parent: h.div.class('flex items-center gap-2').children(title), notes })`.
// Empty notes are skipped; with none left it returns the parent as it is. Give `key` when more than one is drawn in a view.
export const ChartInfoPopover = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly parent: DivElement<Msg>
		readonly notes: ReadonlyArray<string>
		readonly key?: string | undefined
	},
) => {
	const visible = input.notes.filter((note) => note.length > 0)
	if (visible.length === 0) {
		return input.parent
	}
	return Popover(h, {
		key: input.key,
		props: { align: 'start', sideOffset: 4 },
		view: (popover) =>
			input.parent.children(
				PopoverContent(h, popover, {
					class: 'w-96',
					children: [
						h.ul
							.class('flex flex-col gap-1.5 text-xs text-muted-foreground')
							.children(
								...visible.map((note) =>
									h.li
										.key(note)
										.class('flex gap-1.5')
										.children(
											h.span.attr('aria-hidden', 'true').children('·'),
											h.span.children(note),
										),
								),
							),
					],
				}),
				PopoverTrigger(
					popover,
					h.button
						.attrs({ type: 'button', 'aria-label': 'How this chart is computed' })
						.class('text-muted-foreground transition-colors hover:text-foreground'),
				).children(Icon(h, 'Info', Info, { class: 'size-4' })),
			),
	})
}
