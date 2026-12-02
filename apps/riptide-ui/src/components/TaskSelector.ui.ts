import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'
import { Check, ChevronsUpDown, X } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export interface TaskOption {
	id: string
	name: string
}

const TaskSelectorMessage = UiSchema.TaggedEnum({
	ChangedPopoverOpen: { open: Schema.Boolean },
	PressedTriggerKey: {},
	PressedEscape: {},
	ClickedClear: {},
	PickedTask: { name: Schema.String },
})

export const TaskSelectorProps = Schema.Struct({
	// The selected task id.
	value: Schema.NullOr(Schema.String),
	tasks: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
	placeholder: Schema.String,
	disabled: Schema.optional(Schema.Boolean),
	matchTriggerWidth: Schema.optional(Schema.Boolean),
})

// `onChange(taskId | null)`: a pick of the selected task again clears it, as does the clear button.
export const TaskSelectorEvents = UiSchema.TaggedEnum({
	RequestedChangeTask: { taskId: Schema.NullOr(Schema.String) },
})

const TASK_GROUP = 'tasks'

const hasModifier = ({ ctrl, meta }: { readonly ctrl: boolean; readonly meta: boolean }) => ctrl || meta

// Don't intercept when modifier keys are pressed (allow cmd+enter, ctrl+enter hotkeys).
const triggerKeyMessage = (event: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean }) =>
	!hasModifier(event) && (event.key === 'Enter' || event.key === ' ')
		? TaskSelectorMessage.PressedTriggerKey()
		: undefined

// The task picker: a combobox button over a popover with a searchable list. The popover and its trigger share a
// `contents` wrapper, as a top-layer popup can't sit inside the trigger button.
// Draw it as `TaskSelector(h, { props: { value, tasks, placeholder, disabled?, matchTriggerWidth? }, onEmit: { RequestedChangeTask: ({ taskId }) => msg } })`.
export const TaskSelector = Html.component({
	name: 'TaskSelector',
	props: TaskSelectorProps,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: TaskSelectorMessage,
	events: TaskSelectorEvents,
}).make({
	init: () => ({ open: false }),
	update: {
		ChangedPopoverOpen: ($, { open }) => $.evolve({ open }),
		PressedTriggerKey: ($) => $.evolve({ open: (open) => !open }),
		PressedEscape: ($) => $.evolve({ open: false }),
		ClickedClear: ($) => $.emit(TaskSelectorEvents.RequestedChangeTask({ taskId: null })),
		PickedTask: ($, { name }) => {
			const task = $.props.tasks.find((candidate) => candidate.name === name)
			if (task === undefined) {
				return $.model
			}
			// Toggle selection if clicking the same task
			return $.evolve({ open: false }).emit(
				TaskSelectorEvents.RequestedChangeTask({ taskId: task.id === $.props.value ? null : task.id }),
			)
		},
	},
	subscriptions: ({ model }) => [
		model.open &&
			Subscription.make(
				'task-selector-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.TASK_SELECTOR,
					rootScopeDisabled: false,
					componentName: 'TaskSelector',
				}),
			),
		// Escape - close popover and exit editing mode
		model.open &&
			Subscription.make(
				'task-selector-escape',
				hotkeyStream('Escape', {
					scopes: [HOTKEY_SCOPES.TASK_SELECTOR],
					enableOnFormTags: true,
					preventDefault: true,
				}).pipe(Stream.map(() => TaskSelectorMessage.PressedEscape())),
			),
	],
	view: (h, model) => {
		const { value, tasks, placeholder, disabled = false, matchTriggerWidth = false } = h.props
		const listboxId = h.id('listbox')
		const selectedTask = tasks.find((task: TaskOption) => task.id === value)

		return Popover(h, {
			props: { open: model.open, align: 'start', sideOffset: 4 },
			onEmit: { ChangedOpen: ({ open }) => TaskSelectorMessage.ChangedPopoverOpen({ open }) },
			view: (popover) =>
				h.div.class('contents').children(
					PopoverContent(h, popover, {
						class: cn('p-0', matchTriggerWidth ? 'w-[var(--anchor-width)]' : 'min-w-[var(--anchor-width)]'),
						children: [
							Command(h, {
								props: { items: tasks.map((task) => ({ value: task.name, group: TASK_GROUP })) },
								onEmit: {
									Typed: () => undefined,
									Picked: ({ value: name }) => TaskSelectorMessage.PickedTask({ name }),
									Highlighted: () => undefined,
								},
								view: (command) =>
									CommandRoot(h, command).children(
										CommandInput(h, command, { placeholder: 'Search tasks...' }),
										CommandList(h, command, {
											children: [
												CommandEmpty(h, command, {
													children: [
														tasks.length === 0 ? 'No tasks available' : 'No tasks found',
													],
												}),
												...command.layout.map((segment) =>
													CommandGroup(h, {
														group: TASK_GROUP,
														children: segment.items.map((item) => {
															const task = tasks.find(
																(candidate) => candidate.name === item.value,
															)
															return CommandItem(h, command, {
																value: item.value,
																children: [
																	Icon(h, 'Check', Check, {
																		class: cn(
																			'mr-2 h-4 w-4',
																			task !== undefined && value === task.id
																				? 'opacity-100'
																				: 'opacity-0',
																		),
																	}),
																	h.span.class('truncate').children(item.value),
																],
															}).key(item.value)
														}),
													}).key(TASK_GROUP),
												),
											],
										}).attr('id', listboxId),
									),
							}),
						],
					}),
					PopoverTrigger(
						popover,
						Button(h, {
							variant: 'outline',
							class: cn(
								'w-full justify-between font-normal normal-case tracking-normal group',
								!value && 'text-muted-foreground',
							),
						})
							.disabled(disabled)
							.on('keydown', triggerKeyMessage, { preventDefault: true }),
					)
						.attrs({
							role: 'combobox',
							'aria-expanded': String(model.open),
							'aria-controls': listboxId,
						})
						.children(
							h.span.class('truncate').children(selectedTask?.name ?? placeholder),
							h.div.class('flex items-center gap-1 ml-2 shrink-0 ').children(
								value
									? h.span
											.attrs({ role: 'button', 'aria-label': 'Clear selection', tabindex: '-1' })
											.class(
												'text-muted-foreground hover:text-foreground p-0.5 rounded-sm hover:bg-accent/20 ',
											)
											.on('click', TaskSelectorMessage.ClickedClear(), { preventDefault: true })
											.children(
												Icon(h, 'X', X, {
													class: 'h-3 w-3 stroke-accent group-hover:stroke-background',
												}),
											)
									: undefined,
								Icon(h, 'ChevronsUpDown', ChevronsUpDown, {
									class: 'h-4 w-4 stroke-accent group-hover:stroke-background',
								}),
							),
						),
				),
		})
	},
})
