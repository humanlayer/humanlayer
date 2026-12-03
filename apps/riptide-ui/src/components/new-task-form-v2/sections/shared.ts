import type { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge'
import { Button } from '@humanlayer/ui/components/button'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip'

/**
 * shared.ts
 *
 * Shared types and constants used across NewTaskFormV2 section components.
 */

// --- Axis types ---

export type IssueSource = 'inline' | 'linear' | 'jira' | 'github'
export type Workflow = 'rpi' | 'outline_only' | 'prd_tdd' | 'oneshot' | 'freeform'
export type WorkspaceTiming = 'now' | 'later' | 'never'

export function normalizeSelectableWorkflow(workflow: Workflow): Workflow {
	return workflow === 'rpi' ? 'outline_only' : workflow
}

// --- Workflow options constant ---

export const WORKFLOW_OPTIONS: { value: Workflow; label: string; description: string; badge?: string }[] = [
	{
		value: 'outline_only',
		label: 'RPI',
		description: 'Structured workflow with Research / Plan / Implement phases',
	},
	{
		value: 'prd_tdd',
		label: 'PRD-Oriented',
		description: 'Workflow with Product Requirements and Deep Technical Design phases',
		badge: 'alpha',
	},
	{
		value: 'oneshot',
		label: 'Oneshot',
		description: 'Implement the ticket or task directly',
	},
	{
		value: 'freeform',
		label: 'Freeform',
		description: 'A named group of ad-hoc agent sessions',
	},
]

export interface AxisOption<T extends string> {
	readonly value: T
	readonly label: string
	readonly description?: string | undefined
	readonly disabledReason?: string | undefined
	readonly badge?: string | undefined
}

export interface AxisSelectorInput<T extends string, Msg> {
	readonly label: string
	readonly options: ReadonlyArray<AxisOption<T>>
	readonly selected: T
	readonly onSelect: (value: T) => Msg
	readonly disabled?: boolean | undefined
	/** Layout mode: 'flex' for horizontal row, 'grid-2-2' for two rows of two, 'grid-3-2' for legacy 5-option layout */
	readonly layout?: 'flex' | 'grid-2-2' | 'grid-3-2' | undefined
}

// Port of AxisSelector: `AxisSelector(h, { label, options, selected, onSelect: (value) => msg })` returns the root div builder.
export const AxisSelector = <T extends string, Msg>(h: Html.H<Msg>, input: AxisSelectorInput<T, Msg>) => {
	const { label, options, selected, onSelect, disabled } = input
	const layout = input.layout ?? 'flex'
	const selectedOption = options.find((o) => o.value === selected)

	const renderButton = (option: AxisOption<T>, wrapperClassName = 'flex-1 basis-0 min-w-0') => {
		const showDescriptionInButton = layout !== 'flex' && option.description
		const button = Button(h, {
			type: 'button',
			variant: 'outline',
			class: `w-full group relative overflow-hidden ${showDescriptionInButton ? 'h-24 flex-col items-start justify-start gap-1 whitespace-normal py-3 text-left' : ''} ${selected === option.value ? 'bg-accent text-accent-foreground' : ''} ${option.disabledReason ? 'opacity-50 cursor-not-allowed' : ''}`,
		})
			.disabled(disabled === true || !!option.disabledReason)
			.on('click', () => (option.disabledReason ? undefined : onSelect(option.value)))
			.children(
				option.badge &&
					Badge(h, { variant: 'outline', class: 'absolute top-1.5 right-1.5 text-[10px] px-1.5 py-0' })
						.style({
							borderColor: 'color-mix(in srgb, var(--terminal-color-13) 50%, transparent)',
							backgroundColor: 'color-mix(in srgb, var(--terminal-color-13) 10%, transparent)',
							color: 'var(--terminal-color-13)',
						})
						.children(option.badge),
				h.span.children(option.label),
				showDescriptionInButton &&
					h.span
						.class(
							`text-xs font-normal normal-case tracking-normal leading-snug line-clamp-3 group-hover:text-background ${selected === option.value ? 'text-accent-foreground/95' : 'text-foreground/80'}`,
						)
						.children(option.description),
			)

		if (option.disabledReason) {
			const reason = option.disabledReason
			return Tooltip(h, {
				key: `axis-tooltip-${option.value}`,
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(tooltip, h.span.class(wrapperClassName)).children(
						button,
						TooltipContent(h, tooltip, { children: [reason] }),
					),
			})
		}

		return h.div.key(option.value).class(wrapperClassName).children(button)
	}

	const optionsNode =
		layout === 'grid-2-2'
			? h.div.class('grid grid-cols-2 gap-2').children(options.map((option) => renderButton(option, 'min-w-0')))
			: layout === 'grid-3-2'
				? h.div
						.class('space-y-2')
						.children(
							h.div
								.class('grid grid-cols-3 gap-2')
								.children(options.slice(0, 3).map((option) => renderButton(option, 'min-w-0'))),
							options.slice(3).length > 0 &&
								h.div
									.class('grid grid-cols-2 gap-2')
									.children(options.slice(3).map((option) => renderButton(option, 'min-w-0'))),
						)
				: h.div.class('flex gap-3').children(options.map((option) => renderButton(option)))

	return h.div
		.class('space-y-2')
		.children(
			h.p.class('text-sm font-medium').children(label),
			optionsNode,
			selectedOption?.disabledReason &&
				h.p.class('text-sm text-muted-foreground').children(selectedOption.disabledReason),
			layout === 'flex' &&
				!selectedOption?.disabledReason &&
				selectedOption?.description &&
				h.p.class('text-sm text-muted-foreground').children(selectedOption.description),
		)
}
