import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Schema } from 'effect'

export const AutoAdvanceStep = Schema.Literals([
	'questionsToResearch',
	'researchToDesign',
	'planToWorktree',
	'worktreeToImplementation',
	'implementationToPr',
])

/**
some of these can be optional since task screen
determines which to display based on workflow type and 
worktree timing (now / later / never)
A step's `*Toggleable` flag stands for the React `on*Change` callback: the row is drawn only when it is true.
*/
export const SidebarWidgetAutoAdvanceProps = Schema.Struct({
	questionsToResearchEnabled: Schema.Boolean,
	questionsToResearchToggleable: Schema.Boolean,
	researchToDesignEnabled: Schema.Boolean,
	researchToDesignToggleable: Schema.Boolean,
	planToWorktreeEnabled: Schema.Boolean,
	planToWorktreeToggleable: Schema.Boolean,
	planAutoAdvanceLabel: Schema.optional(Schema.String),
	planAutoAdvanceTitle: Schema.optional(Schema.String),
	worktreeToImplementationEnabled: Schema.Boolean,
	worktreeToImplementationToggleable: Schema.Boolean,
	implementationToPrEnabled: Schema.Boolean,
	implementationToPrToggleable: Schema.Boolean,
	isDisabled: Schema.optional(Schema.Boolean),
})

export const SidebarWidgetAutoAdvanceEvents = UiSchema.TaggedEnum({
	ToggledAutoAdvance: { step: AutoAdvanceStep, enabled: Schema.Boolean },
})

const SidebarWidgetAutoAdvanceMessage = UiSchema.TaggedEnum({
	ToggledAutoAdvanceSwitch: { step: AutoAdvanceStep, enabled: Schema.Boolean },
})

export const SidebarWidgetAutoAdvance = Html.component({
	name: 'SidebarWidgetAutoAdvance',
	props: SidebarWidgetAutoAdvanceProps,
	model: Schema.Struct({}),
	message: SidebarWidgetAutoAdvanceMessage,
	events: SidebarWidgetAutoAdvanceEvents,
}).make({
	init: () => ({}),
	update: {
		ToggledAutoAdvanceSwitch: ($, { step, enabled }) =>
			$.emit(SidebarWidgetAutoAdvanceEvents.ToggledAutoAdvance({ step, enabled })),
	},
	view: (h) => {
		const props = h.props
		const toggle = (input: {
			readonly id: string
			readonly label: string
			readonly title: string
			readonly step: typeof AutoAdvanceStep.Type
			readonly checked: boolean
		}) =>
			h.div
				.class('flex items-center justify-between gap-4')
				.attr('title', input.title)
				.key(input.id)
				.children(
					Label(h, { class: 'text-xs font-mono' }).attr('for', input.id).children(input.label),
					Switch(h, {
						checked: input.checked,
						disabled: props.isDisabled,
						onCheckedChange: (enabled) =>
							SidebarWidgetAutoAdvanceMessage.ToggledAutoAdvanceSwitch({ step: input.step, enabled }),
					}).attr('id', input.id),
				)
		return h.div.class('space-y-1.5 p-2 overflow-y-auto h-full font-mono').children(
			props.questionsToResearchToggleable &&
				toggle({
					id: 'aa-questions-to-research',
					label: 'Questions → Research',
					title: 'Automatically launch research when questions session completes',
					step: 'questionsToResearch',
					checked: props.questionsToResearchEnabled,
				}),
			props.researchToDesignToggleable &&
				toggle({
					id: 'aa-research-to-design',
					label: 'Research → Design',
					title: 'Automatically launch design discussion when research session completes',
					step: 'researchToDesign',
					checked: props.researchToDesignEnabled,
				}),
			props.planToWorktreeToggleable &&
				toggle({
					id: 'aa-plan-to-worktree',
					label: props.planAutoAdvanceLabel ?? 'Plan → Worktree',
					title: props.planAutoAdvanceTitle ?? 'Automatically set up worktree when plan session completes',
					step: 'planToWorktree',
					checked: props.planToWorktreeEnabled,
				}),
			props.worktreeToImplementationToggleable &&
				toggle({
					id: 'aa-worktree-to-implementation',
					label: 'Worktree → Implementation',
					title: 'Automatically launch implementation when worktree setup completes',
					step: 'worktreeToImplementation',
					checked: props.worktreeToImplementationEnabled,
				}),
			props.implementationToPrToggleable &&
				toggle({
					id: 'aa-implementation-to-pr',
					label: 'Implementation → PR',
					title: 'Automatically generate PR description when implementation completes',
					step: 'implementationToPr',
					checked: props.implementationToPrEnabled,
				}),
		)
	},
})
