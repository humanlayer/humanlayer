import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import type { UseFormReturn } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'

import { normalizeSelectableWorkflow, WORKFLOW_OPTIONS, type Workflow, type WorkspaceTiming } from './shared'
import { AxisSelector } from './shared.ui'
import { workflowCreatesImplementationArtifact, workflowUsesRpiArtifactPipeline } from './workflow-artifacts'

const WorkflowSchema = Schema.Literals(['rpi', 'outline_only', 'prd_tdd', 'oneshot', 'freeform'])
const WorkspaceTimingSchema = Schema.Literals(['now', 'later', 'never'])
const TaskSettingSchema = Schema.Literals([
	'autoAdvanceResearchToDesign',
	'autoAdvanceStructureOutlineToPR',
	'autoAdvanceImplementationToPR',
	'sendArtifactUpdatesToSlack',
])

// Axis preferences persistence needs the parent's context (hostId, directory), so the section asks for it as an event.
export const WorkflowSectionEvents = UiSchema.TaggedEnum({
	RequestedPersistAxisPreferences: { workflow: WorkflowSchema, workspaceTiming: WorkspaceTimingSchema },
})

const WorkflowSectionModel = Schema.Struct({
	hasForm: Schema.Boolean,
	workflow: Schema.UndefinedOr(WorkflowSchema),
	isSubmitting: Schema.Boolean,
	autoAdvanceQuestionsToResearch: Schema.Boolean,
	autoAdvanceStructureOutlineToPR: Schema.Boolean,
	autoAdvanceImplementationToPR: Schema.Boolean,
	sendArtifactUpdatesToSlack: Schema.Boolean,
})

const WorkflowSectionMessage = UiSchema.TaggedEnum({
	ChangedForm: { hasForm: Schema.Boolean, workflow: Schema.UndefinedOr(WorkflowSchema) },
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	ChangedTaskSettings: {
		autoAdvanceQuestionsToResearch: Schema.Boolean,
		autoAdvanceStructureOutlineToPR: Schema.Boolean,
		autoAdvanceImplementationToPR: Schema.Boolean,
		sendArtifactUpdatesToSlack: Schema.Boolean,
	},
	PickedWorkflow: { workflow: WorkflowSchema },
	ToggledAutoAdvanceQuestionsToResearch: { checked: Schema.Boolean },
	ToggledAutoAdvanceStructureOutlineToPR: { checked: Schema.Boolean },
	ToggledAutoAdvanceImplementationToPR: { checked: Schema.Boolean },
	ToggledSendArtifactUpdatesToSlack: { checked: Schema.Boolean },
	SucceededChangeWorkflow: { workflow: WorkflowSchema, workspaceTiming: WorkspaceTimingSchema },
})

interface FormSnapshot {
	readonly hasForm: boolean
	readonly workflow: Workflow | undefined
}

const NO_FORM: FormSnapshot = { hasForm: false, workflow: undefined }

// `useWatch` on `workflow`.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot =>
	form === null ? NO_FORM : { hasForm: true, workflow: form.getValues('workflow') }

const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot> =>
	form === null
		? Stream.make(NO_FORM)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			})

const readTaskSettings = () => {
	const state = useTaskSettingsStore.getState()
	return {
		autoAdvanceQuestionsToResearch: state.autoAdvanceResearchToDesign,
		autoAdvanceStructureOutlineToPR: state.autoAdvanceStructureOutlineToPR,
		autoAdvanceImplementationToPR: state.autoAdvanceImplementationToPR,
		sendArtifactUpdatesToSlack: state.sendArtifactUpdatesToSlack,
	}
}

// `handleWorkflowChange`: set the form value and the remembered preference; a oneshot workflow without a workspace "now" forces the timing to "never".
const ChangeWorkflow = Command.make(
	'app/new-task-form/ChangeWorkflow',
	{ args: { workflow: WorkflowSchema } },
	({ workflow }) =>
		Effect.sync(() => {
			const form = useNewTaskFormStore.getState().form
			if (!form) {
				return Component.noop
			}
			const { setV2Workflow, setV2WorkspaceTiming } = useTaskSettingsStore.getState()

			form.setValue('workflow', workflow)
			setV2Workflow(workflow)

			// For oneshot workflow w/ worktree timing 'later', update to 'never'
			let workspaceTiming: WorkspaceTiming = form.getValues('workspaceTiming')
			const shouldForceWorkspaceTimingToNever = workflow === 'oneshot' && workspaceTiming !== 'now'

			if (shouldForceWorkspaceTimingToNever) {
				workspaceTiming = 'never'
				form.setValue('workspaceTiming', 'never')
				setV2WorkspaceTiming('never')
			}

			return WorkflowSectionMessage.SucceededChangeWorkflow({ workflow, workspaceTiming })
		}),
)

// The switches write straight to the task settings store.
const WriteTaskSetting = Command.make(
	'app/new-task-form/WriteTaskSetting',
	{ args: { setting: TaskSettingSchema, checked: Schema.Boolean } },
	({ setting, checked }) =>
		Effect.sync(() => {
			const state = useTaskSettingsStore.getState()
			switch (setting) {
				case 'autoAdvanceResearchToDesign':
					state.setAutoAdvanceResearchToDesign(checked)
					break
				case 'autoAdvanceStructureOutlineToPR':
					state.setAutoAdvanceStructureOutlineToPR(checked)
					break
				case 'autoAdvanceImplementationToPR':
					state.setAutoAdvanceImplementationToPR(checked)
					break
				case 'sendArtifactUpdatesToSlack':
					state.setSendArtifactUpdatesToSlack(checked)
					break
			}
			return Component.noop
		}),
)

// The workflow axis and the auto-advance switches of the new task form. Draws a `contents` box around them, which React drew as a fragment.
export const WorkflowSection = Html.component({
	name: 'WorkflowSection',
	props: Schema.Struct({}),
	model: WorkflowSectionModel,
	message: WorkflowSectionMessage,
	events: WorkflowSectionEvents,
}).make({
	init: () => ({
		...readSnapshot(useNewTaskFormStore.getState().form),
		isSubmitting: useNewTaskFormStore.getState().submitState.isSubmitting,
		...readTaskSettings(),
	}),
	update: {
		ChangedForm: ($, snapshot) => $.evolve(snapshot),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		ChangedTaskSettings: ($, settings) => $.evolve(settings),
		PickedWorkflow: ($, { workflow }) => $.evolve({ workflow }).run(ChangeWorkflow.make({ workflow })),
		SucceededChangeWorkflow: ($, { workflow, workspaceTiming }) =>
			$.emit(WorkflowSectionEvents.RequestedPersistAxisPreferences({ workflow, workspaceTiming })),
		ToggledAutoAdvanceQuestionsToResearch: ($, { checked }) =>
			$.evolve({ autoAdvanceQuestionsToResearch: checked }).run(
				WriteTaskSetting.make({ setting: 'autoAdvanceResearchToDesign', checked }),
			),
		ToggledAutoAdvanceStructureOutlineToPR: ($, { checked }) =>
			$.evolve({ autoAdvanceStructureOutlineToPR: checked }).run(
				WriteTaskSetting.make({ setting: 'autoAdvanceStructureOutlineToPR', checked }),
			),
		ToggledAutoAdvanceImplementationToPR: ($, { checked }) =>
			$.evolve({ autoAdvanceImplementationToPR: checked }).run(
				WriteTaskSetting.make({ setting: 'autoAdvanceImplementationToPR', checked }),
			),
		ToggledSendArtifactUpdatesToSlack: ($, { checked }) =>
			$.evolve({ sendArtifactUpdatesToSlack: checked }).run(
				WriteTaskSetting.make({ setting: 'sendArtifactUpdatesToSlack', checked }),
			),
	},
	subscriptions: () => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((snapshot) => WorkflowSectionMessage.ChangedForm(snapshot)),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => WorkflowSectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
		Subscription.make(
			'task-settings',
			zustandStream(useTaskSettingsStore).pipe(
				Stream.map(() => WorkflowSectionMessage.ChangedTaskSettings(readTaskSettings())),
			),
		),
	],
	view: (h, model) => {
		if (!model.hasForm) {
			return h.text('')
		}
		const { workflow, isSubmitting } = model

		const showRpiAutoAdvanceControls = workflowUsesRpiArtifactPipeline(workflow)
		const showOneshotAutoAdvanceControls = workflowCreatesImplementationArtifact(workflow)
		const showSlackArtifactNotificationPreference = workflowUsesRpiArtifactPipeline(workflow)

		return h.div.class('contents').children(
			// Workflow axis
			AxisSelector(h, {
				label: 'Workflow',
				options: WORKFLOW_OPTIONS,
				selected: normalizeSelectableWorkflow(workflow ?? 'freeform'),
				onSelect: (value) => WorkflowSectionMessage.PickedWorkflow({ workflow: value }),
				disabled: isSubmitting,
				layout: 'grid-2-2',
			}),

			// Auto-advance toggles - RPI workflows
			showRpiAutoAdvanceControls &&
				h.div.class('space-y-3').children(
					h.div.class('flex items-center gap-3').children(
						Switch(h, {
							checked: model.autoAdvanceQuestionsToResearch,
							onCheckedChange: (checked) =>
								WorkflowSectionMessage.ToggledAutoAdvanceQuestionsToResearch({ checked }),
							disabled: isSubmitting,
						}).attr('id', 'v2-auto-advance'),
						Label(h, { class: 'text-sm font-medium leading-none' })
							.attr('for', 'v2-auto-advance')
							.children('Auto-advance questions -> research -> design'),
					),
					workflow === 'rpi' &&
						h.div.class('flex items-center gap-3').children(
							Switch(h, {
								checked: model.autoAdvanceStructureOutlineToPR,
								onCheckedChange: (checked) =>
									WorkflowSectionMessage.ToggledAutoAdvanceStructureOutlineToPR({ checked }),
								disabled: isSubmitting,
							}).attr('id', 'v2-auto-advance-structure-outline'),
							Label(h, { class: 'text-sm font-medium leading-none' })
								.attr('for', 'v2-auto-advance-structure-outline')
								.children('Auto-advance plan -> worktree -> implementation -> PR'),
						),
				),

			// Auto-advance toggle - Oneshot workflow
			showOneshotAutoAdvanceControls &&
				h.div.class('space-y-3').children(
					h.div.class('flex items-center gap-3').children(
						Switch(h, {
							checked: model.autoAdvanceImplementationToPR,
							onCheckedChange: (checked) =>
								WorkflowSectionMessage.ToggledAutoAdvanceImplementationToPR({ checked }),
							disabled: isSubmitting,
						}).attr('id', 'v2-auto-advance-impl-to-pr'),
						Label(h, { class: 'text-sm font-medium leading-none' })
							.attr('for', 'v2-auto-advance-impl-to-pr')
							.children('Open a PR when implementation complete'),
					),
				),

			// Slack artifact notifications are only configurable for RPI-style artifact pipelines.
			showSlackArtifactNotificationPreference &&
				h.div.class('flex items-center gap-3').children(
					Switch(h, {
						checked: model.sendArtifactUpdatesToSlack,
						onCheckedChange: (checked) =>
							WorkflowSectionMessage.ToggledSendArtifactUpdatesToSlack({ checked }),
						disabled: isSubmitting,
					}).attr('id', 'v2-send-artifact-updates-to-slack'),
					Label(h, { class: 'text-sm font-medium leading-none' })
						.attr('for', 'v2-send-artifact-updates-to-slack')
						.children('Send new artifacts and comments to Slack'),
				),
		)
	},
})
