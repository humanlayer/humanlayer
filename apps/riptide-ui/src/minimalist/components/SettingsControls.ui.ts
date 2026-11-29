import { Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Stream } from 'effect'

import { selectWithArrows } from '@/minimalist/lib/roving'

// The pieces every settings page is built from: titled groups of label-and-control rows.
export const SettingsGroup = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly title?: string | undefined; readonly children: C },
) =>
	h.section.children(
		input.title ? h.h2.class('h2').children(input.title) : null,
		h.div.class('group').children(input.children),
	)

export const SettingRow = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly description?: string | undefined
		readonly htmlFor?: string | undefined
		readonly children: C
	},
) =>
	h.div
		.class('srow')
		.children(
			h.div
				.class('l')
				.children(
					h.label.attr('for', input.htmlFor).children(h.b.children(input.label)),
					input.description ? h.span.children(input.description) : null,
				),
			input.children,
		)

export const Toggle = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly id: string
		readonly checked: boolean
		readonly onChange: (checked: boolean) => Msg
		readonly label: string
	},
) =>
	h.button
		.attrs({
			id: input.id,
			type: 'button',
			role: 'switch',
			'aria-checked': String(input.checked),
			'aria-label': input.label,
		})
		.class(input.checked ? 'toggle on' : 'toggle')
		.on('click', () => input.onChange(!input.checked))

// `selectWithArrows` on the row's keydown: it needs the row element and a conditional preventDefault, which a handler cannot give.
export const RovingKeys = Mount.makeStream('RovingKeys', {}, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKeyDown = (event: KeyboardEvent) => {
					// SAFETY: selectWithArrows reads only key, currentTarget and preventDefault.
					selectWithArrows({
						key: event.key,
						currentTarget: node,
						preventDefault: () => event.preventDefault(),
					} as Parameters<typeof selectWithArrows>[0])
				}
				node.addEventListener('keydown', onKeyDown)
				return onKeyDown
			}),
			(onKeyDown) => Effect.sync(() => node.removeEventListener('keydown', onKeyDown)),
		),
	),
)

export const Segmented = <Msg, T extends string>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly value: T
		readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>
		readonly onChange: (value: T) => Msg
	},
) =>
	h.div
		.class('seg')
		.attrs({ role: 'radiogroup', 'aria-label': input.label })
		.onMount(RovingKeys())
		.children(
			...input.options.map((option) =>
				h.button
					.key(option.value)
					.attrs({
						type: 'button',
						role: 'radio',
						'aria-checked': String(input.value === option.value),
						tabindex: input.value === option.value ? '0' : '-1',
					})
					.class(input.value === option.value ? 'on' : undefined)
					.on('click', () => input.onChange(option.value))
					.children(option.label),
			),
		)
