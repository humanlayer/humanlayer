import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ResolvedTaskWorkflowType } from '@humanlayer/schemas/effect/taskconfiguration'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ChevronDown, Route } from 'lucide'

import {
	NAMED_WORKFLOW_OPTIONS,
	selectTaskWorkflow,
	TASK_SIZE_WORKFLOW_OPTIONS,
	workflowChoiceForResolved,
	workflowLabel,
	type WorkflowAutoAdvanceMemory,
} from '@/modules/launcher-v3/launcher-v3-workflow'

const ALL_WORKFLOW_OPTIONS = [...NAMED_WORKFLOW_OPTIONS, ...TASK_SIZE_WORKFLOW_OPTIONS]

// The form's `workflowType`, `autoAdvance` and `workflowPresentation` values come in as props, and a change goes out as events.
export const LauncherWorkflowControlProps = Schema.Struct({
	workflowType: opaque<ResolvedTaskWorkflowType>(),
	autoAdvance: Schema.Boolean,
	presentation: Schema.Literals(['named', 'task-size']),
	disabled: Schema.optional(Schema.Boolean),
})

// `memory` is the auto-advance each workflow type had before the user left it, and `opened` is whether the menu has been opened at least once.
export const LauncherWorkflowControlModel = Schema.Struct({
	opened: Schema.Boolean,
	memory: opaque<WorkflowAutoAdvanceMemory>(),
})

export const LauncherWorkflowControlMessage = UiSchema.TaggedEnum({
	RequestedOpenWorkflowMenu: {},
	RequestedCloseWorkflowMenu: {},
	PickedWorkflow: { value: Schema.String },
})

export const LauncherWorkflowControlEvents = UiSchema.TaggedEnum({
	SelectedWorkflow: { workflowType: opaque<ResolvedTaskWorkflowType>(), autoAdvance: Schema.Boolean },
	RequestedRevealGraph: {},
})

export const LauncherWorkflowControl = Html.component({
	name: 'LauncherWorkflowControl',
	props: LauncherWorkflowControlProps,
	model: LauncherWorkflowControlModel,
	message: LauncherWorkflowControlMessage,
	events: LauncherWorkflowControlEvents,
}).make({
	init: ({ props }) => ({ opened: false, memory: { [props.workflowType]: props.autoAdvance } }),
	update: {
		RequestedOpenWorkflowMenu: ($) => $.evolve({ opened: true }),
		RequestedCloseWorkflowMenu: ($) =>
			$.model.opened ? $.emit(LauncherWorkflowControlEvents.RequestedRevealGraph()) : $.model,
		PickedWorkflow: ($, { value }) => {
			const choice = ALL_WORKFLOW_OPTIONS.find((option) => option.value === value)?.value
			if (choice === undefined) {
				return $.model
			}
			const next = selectTaskWorkflow(
				{ workflowType: $.props.workflowType, autoAdvance: $.props.autoAdvance },
				choice,
				$.model.memory,
			)
			return $.evolve({ memory: next.memory }).emit(
				LauncherWorkflowControlEvents.SelectedWorkflow({
					workflowType: next.workflow.workflowType,
					autoAdvance: next.workflow.autoAdvance,
				}),
			)
		},
	},
	view: (h) => {
		const { workflowType, autoAdvance, presentation } = h.props
		const disabled = h.props.disabled ?? false
		const workflow = { workflowType, autoAdvance }
		const options = presentation === 'task-size' ? TASK_SIZE_WORKFLOW_OPTIONS : NAMED_WORKFLOW_OPTIONS
		const selectedChoice = workflowChoiceForResolved(presentation, workflow)
		const selectedLabel =
			options.find((option) => option.value === selectedChoice)?.label ?? workflowLabel(workflow)

		return DropdownMenu(h, {
			props: {
				items: options.map((option) => ({
					value: option.value,
					label: option.label,
					checked: option.value === selectedChoice,
				})),
				align: 'start',
				// Radix slides a popup that overflows along the trigger's edge; the kit would flip its alignment.
				collisionAvoidance: { align: 'shift', fallbackAxisSide: 'none' },
			},
			onEmit: {
				RequestedOpen: () => LauncherWorkflowControlMessage.RequestedOpenWorkflowMenu(),
				RequestedClose: () => LauncherWorkflowControlMessage.RequestedCloseWorkflowMenu(),
				Picked: ({ value }) => LauncherWorkflowControlMessage.PickedWorkflow({ value }),
			},
			// A view draws one node, and Radix's trigger and portalled content are two: this `contents` wrapper is the kit's forced one, as for a submenu.
			view: (menu) =>
				h.div.class('contents').children(
					DropdownMenuContent(h, menu, {
						class: 'w-80',
						children: [
							DropdownMenuLabel(h, {
								class: 'font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground',
							}).children(
								presentation === 'task-size'
									? 'How big is this task?'
									: 'How should HumanLayer run this task?',
							),
							DropdownMenuRadioGroup(h, menu).children(
								options.map((option) =>
									DropdownMenuRadioItem(h, menu, {
										value: option.value,
										checked: option.value === selectedChoice,
										class: 'items-start py-2',
										children: [
											h.span
												.class('flex min-w-0 flex-col')
												.children(
													h.span.children(option.label),
													h.span
														.class('text-xs font-normal text-muted-foreground')
														.children(option.description),
												),
										],
									}).key(option.value),
								),
							),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: 'h-7 gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
						})
							.disabled(disabled)
							.attr('aria-label', `Workflow: ${selectedLabel}`),
						{ disabled },
					).children(
						Icon(h, 'Route', Route, { class: 'size-3.5' }),
						h.span.class('group-data-[density=minimal]/tray:hidden').children(selectedLabel),
						Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3 opacity-50' }),
					),
				),
		})
	},
})
