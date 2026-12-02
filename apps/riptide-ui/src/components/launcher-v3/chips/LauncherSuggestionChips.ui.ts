import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Plug, Server, X } from 'lucide'

export type LauncherSuggestionChipKind = 'integration' | 'host'

export interface LauncherSuggestionChip {
	id: string
	label: string
	kind: LauncherSuggestionChipKind
}

const ChipIcon = <Msg>(h: Html.H<Msg>, kind: LauncherSuggestionChipKind) =>
	kind === 'host'
		? Icon(h, 'Server', Server, { class: 'size-3 shrink-0' })
		: Icon(h, 'Plug', Plug, { class: 'size-3 shrink-0' })

/** Suggested-action chips rendered underneath the composer box. Draws nothing without chips. */
export const LauncherSuggestionChips = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly chips: readonly LauncherSuggestionChip[]
		readonly disabled?: boolean | undefined
		readonly onSelectChip: (chipId: string) => Msg
		readonly onDismissChip: (chipId: string) => Msg
	},
) => {
	if (input.chips.length === 0) {
		return undefined
	}
	const disabled = input.disabled ?? false

	return h.section
		.attr('aria-label', 'Suggested actions')
		.class('flex flex-wrap items-center gap-1.5')
		.children(
			input.chips.map((chip) =>
				h.span
					.key(chip.id)
					.class('flex h-6 items-center overflow-hidden bg-muted/60 text-[11px] text-muted-foreground')
					.children(
						h.button
							.attr('type', 'button')
							.disabled(disabled)
							.on('click', () => input.onSelectChip(chip.id))
							.class(
								'flex h-full cursor-pointer items-center gap-1.5 pl-2.5 pr-1.5 transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
							)
							.children(ChipIcon(h, chip.kind), chip.label),
						h.button
							.attr('type', 'button')
							.disabled(disabled)
							.on('click', () => input.onDismissChip(chip.id))
							.attr('aria-label', `Dismiss ${chip.label}`)
							.attr('title', 'Dismiss suggestion')
							.class(
								'flex h-full cursor-pointer items-center px-1.5 transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
							)
							.children(Icon(h, 'X', X, { class: 'size-3' })),
					),
			),
		)
}
