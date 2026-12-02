import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	type DropdownMenuParts,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ChevronDown } from 'lucide'

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// The kit hands a pick back as a value: this one cannot be an option's.
const CLEAR_FILTER = '\u0000clear-filter'

export interface FilterDropdownInput<Msg, T extends string> {
	// Singular noun for the filtered dimension (e.g. "model", "agent", "repo"); labels derive from it.
	readonly noun: string
	// Distinct options present in the currently active date range.
	readonly options: ReadonlyArray<T>
	// Currently selected options; empty = no filter.
	readonly selected: ReadonlyArray<T>
	readonly onChange: (selected: T[]) => Msg
	readonly class?: string | undefined
	// Every dropdown drawn in one parent needs its own key.
	readonly key?: string | undefined
}

const labelOf = (noun: string, selected: ReadonlyArray<string>) => {
	const plural = `${noun}s`
	return selected.length === 0
		? plural.charAt(0).toUpperCase() + plural.slice(1)
		: `${selected.length} ${selected.length === 1 ? noun : plural}`
}

// The selected values no option carries any more: still listed, checked, so they can be seen and cleared.
const strandedOf = <T extends string>(input: Pick<FilterDropdownInput<unknown, T>, 'options' | 'selected'>) =>
	input.selected.filter((value) => !input.options.includes(value))

const itemsOf = <T extends string>(input: Pick<FilterDropdownInput<unknown, T>, 'options' | 'selected'>) => {
	const selectedSet = new Set(input.selected)
	const values: Array<{ value: string; label: string; checked: boolean | undefined }> = [
		...input.options.map((value) => ({ value, label: value, checked: selectedSet.has(value) })),
		...strandedOf(input).map((value) => ({ value, label: value, checked: true })),
	]
	return values.concat(
		input.selected.length > 0 ? [{ value: CLEAR_FILTER, label: 'Clear filter', checked: undefined }] : [],
	)
}

// A pick toggles its value; the clear item empties the filter.
const changedBy = <Msg, T extends string>(input: FilterDropdownInput<Msg, T>, value: string) => {
	if (value === CLEAR_FILTER) {
		return input.onChange([])
	}
	const selectedValue = input.selected.find((candidate) => candidate === value)
	if (selectedValue !== undefined) {
		return input.onChange(input.selected.filter((candidate) => candidate !== value))
	}
	const optionValue = input.options.find((candidate) => candidate === value)
	return optionValue === undefined ? undefined : input.onChange([...input.selected, optionValue])
}

const checkboxItem = <Msg>(h: Html.H<Msg>, menu: DropdownMenuParts, value: string, checked: boolean) =>
	// React cancelled the select, so the menu stays open while the filter is edited.
	DropdownMenuCheckboxItem(h, menu, { value, checked, closeOnClick: false, children: [value] }).key(value)

// Compact multi-select dropdown for filtering one dimension of the scatter. The popup is drawn in place before the
// trigger, so the trigger's parent element is passed in:
// `FilterDropdown(h, { parent: h.div.class('flex gap-2'), noun: 'model', options, selected, onChange: (next) => msg })`.
// Several dropdowns in one parent: `FilterDropdowns(h, { parent, dropdowns: [{ key, noun, options, selected, onChange }, ...] })`.
export const FilterDropdown = <Msg, T extends string>(
	h: Html.H<Msg>,
	input: FilterDropdownInput<Msg, T> & { readonly parent: DivElement<Msg> },
) => FilterDropdowns(h, { parent: input.parent, dropdowns: [input] })

export const FilterDropdowns = <Msg, T extends string>(
	h: Html.H<Msg>,
	input: {
		readonly parent: DivElement<Msg>
		readonly dropdowns: ReadonlyArray<FilterDropdownInput<Msg, T>>
	},
) => {
	const draw = (
		index: number,
		contents: ReadonlyArray<View.Input<Msg>>,
		triggers: ReadonlyArray<View.Input<Msg>>,
	): View.Child<Msg> | DivElement<Msg> => {
		const dropdown = input.dropdowns[index]
		if (dropdown === undefined) {
			return input.parent.children(...contents, ...triggers)
		}
		const { noun, options, selected } = dropdown
		const stranded = strandedOf(dropdown)
		return DropdownMenu(h, {
			key: dropdown.key,
			props: { items: itemsOf(dropdown), align: 'start' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => changedBy(dropdown, value),
			},
			view: (menu) =>
				draw(
					index + 1,
					[
						...contents,
						DropdownMenuContent(h, menu, {
							class: 'max-h-80 overflow-y-auto',
							children: [
								DropdownMenuLabel(h).children(`Filter by ${noun}`),
								DropdownMenuSeparator(h, menu).key('separator-options'),
								options.length === 0 && stranded.length === 0
									? h.div
											.class('px-2 py-1.5 text-sm text-muted-foreground')
											.children(`No ${noun}s in range`)
									: undefined,
								...options.map((value) => checkboxItem(h, menu, value, selected.includes(value))),
								stranded.length > 0
									? DropdownMenuSeparator(h, menu).key('separator-stranded')
									: undefined,
								...stranded.map((value) => checkboxItem(h, menu, value, true)),
								selected.length > 0 ? DropdownMenuSeparator(h, menu).key('separator-clear') : undefined,
								selected.length > 0
									? DropdownMenuItem(h, menu, {
											value: CLEAR_FILTER,
											closeOnClick: false,
											children: ['Clear filter'],
										}).key('clear')
									: undefined,
							],
						}).key(`content-${dropdown.key ?? noun}`),
					],
					[
						...triggers,
						DropdownMenuTrigger(menu, Button(h, { variant: 'outline', size: 'sm', class: dropdown.class }))
							.key(`trigger-${dropdown.key ?? noun}`)
							.children(
								labelOf(noun, selected),
								Icon(h, 'ChevronDown', ChevronDown, { class: 'ml-1 size-3.5 opacity-50' }),
							),
					],
				),
		})
	}
	return draw(0, [], [])
}
