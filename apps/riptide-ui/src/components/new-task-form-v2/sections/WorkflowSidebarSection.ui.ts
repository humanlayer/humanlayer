import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { type AutoAdvanceEdge, WorkflowGraphLite, type WorkflowPhase } from '@humanlayer/ui/components/workflow-graph'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'
import { createElement } from 'react'
import type { UseFormReturn } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'
import { getWorkflowPhases } from '@/lib/workflow-phases'

import type { Workflow, WorkspaceTiming } from './shared'

const WorkflowSchema = Schema.Literals(['rpi', 'outline_only', 'prd_tdd', 'oneshot', 'freeform'])
const WorkspaceTimingSchema = Schema.Literals(['now', 'later', 'never'])

export function getWorkflowAutoAdvanceEdges(
	workflow: Workflow,
	workspaceTiming: WorkspaceTiming,
	autoAdvanceQuestionsToResearch: boolean,
	autoAdvanceStructureOutlineToPR: boolean,
	autoAdvanceImplementationToPR: boolean,
): AutoAdvanceEdge[] {
	const edges: AutoAdvanceEdge[] = []

	if (autoAdvanceQuestionsToResearch) {
		if (workflow === 'rpi' || workflow === 'outline_only') {
			edges.push(
				{ fromLabel: 'rpi:research-questions', toLabel: 'rpi:research' },
				{ fromLabel: 'rpi:research', toLabel: 'rpi:design' },
			)
		}

		if (workflow === 'prd_tdd') {
			edges.push(
				{ fromLabel: 'rpi:research-questions', toLabel: 'rpi:research' },
				{ fromLabel: 'rpi:research', toLabel: 'rpi:design-prd' },
			)
		}
	}

	if (workflow === 'rpi' && autoAdvanceStructureOutlineToPR) {
		edges.push(
			workspaceTiming === 'later'
				? { fromLabel: 'rpi:plan', toLabel: 'rpi:worktree-setup' }
				: { fromLabel: 'rpi:plan', toLabel: 'rpi:implementation' },
		)

		if (workspaceTiming === 'later') {
			edges.push({ fromLabel: 'rpi:worktree-setup', toLabel: 'rpi:implementation' })
		}

		edges.push({ fromLabel: 'rpi:implementation', toLabel: 'rpi:describe-pr' })
	}

	if (workflow === 'oneshot' && autoAdvanceImplementationToPR) {
		edges.push({ fromLabel: 'rpi:implementation', toLabel: 'rpi:describe-pr' })
	}

	return edges
}

const WorkflowSidebarSectionMessage = UiSchema.TaggedEnum({
	ChangedForm: {
		hasForm: Schema.Boolean,
		workflow: Schema.UndefinedOr(WorkflowSchema),
		workspaceTiming: Schema.UndefinedOr(WorkspaceTimingSchema),
	},
	ChangedTaskSettings: {
		autoAdvanceQuestionsToResearch: Schema.Boolean,
		autoAdvanceStructureOutlineToPR: Schema.Boolean,
		autoAdvanceImplementationToPR: Schema.Boolean,
	},
})

interface FormSnapshot {
	readonly hasForm: boolean
	readonly workflow: Workflow | undefined
	readonly workspaceTiming: WorkspaceTiming | undefined
}

const NO_FORM: FormSnapshot = { hasForm: false, workflow: undefined, workspaceTiming: undefined }

// `useWatch` on `workflow` and `workspaceTiming`.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot =>
	form === null
		? NO_FORM
		: { hasForm: true, workflow: form.getValues('workflow'), workspaceTiming: form.getValues('workspaceTiming') }

const sameSnapshot = (left: FormSnapshot, right: FormSnapshot) =>
	left.hasForm === right.hasForm && left.workflow === right.workflow && left.workspaceTiming === right.workspaceTiming

// The form emits on every keystroke; only a change of these two values reaches the Model.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot> =>
	form === null
		? Stream.make(NO_FORM)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			}).pipe(Stream.changesWith(sameSnapshot))

const readTaskSettings = () => {
	const state = useTaskSettingsStore.getState()
	return {
		autoAdvanceQuestionsToResearch: state.autoAdvanceResearchToDesign,
		autoAdvanceStructureOutlineToPR: state.autoAdvanceStructureOutlineToPR,
		autoAdvanceImplementationToPR: state.autoAdvanceImplementationToPR,
	}
}

const NO_SESSIONS: never[] = []

interface GraphData {
	readonly phases: WorkflowPhase[]
	readonly edges: AutoAdvanceEdge[]
}

// `useMemo`: the graph keeps its data by identity while the inputs stay equal.
let lastGraph: { readonly key: string; readonly data: GraphData } | undefined

const graphOf = (
	workflow: Workflow | undefined,
	workspaceTiming: WorkspaceTiming | undefined,
	autoAdvanceQuestionsToResearch: boolean,
	autoAdvanceStructureOutlineToPR: boolean,
	autoAdvanceImplementationToPR: boolean,
): GraphData => {
	const key = [
		workflow,
		workspaceTiming,
		autoAdvanceQuestionsToResearch,
		autoAdvanceStructureOutlineToPR,
		autoAdvanceImplementationToPR,
	].join('|')
	if (lastGraph?.key === key) {
		return lastGraph.data
	}
	const data = {
		phases: getWorkflowPhases(workflow === 'freeform' || !workflow ? null : workflow, workspaceTiming ?? 'later'),
		edges: getWorkflowAutoAdvanceEdges(
			workflow ?? 'freeform',
			workspaceTiming ?? 'later',
			autoAdvanceQuestionsToResearch,
			autoAdvanceStructureOutlineToPR,
			autoAdvanceImplementationToPR,
		),
	}
	lastGraph = { key, data }
	return data
}

// WorkflowSidebarSection renders the workflow graph visualization. No props: all state comes from the stores, and the
// graph itself (xyflow) stays on React, hosted by `MountReact` on the element that held it.
export const WorkflowSidebarSection = Html.component({
	name: 'WorkflowSidebarSection',
	props: Schema.Struct({}),
	model: Schema.Struct({
		hasForm: Schema.Boolean,
		workflow: Schema.UndefinedOr(WorkflowSchema),
		workspaceTiming: Schema.UndefinedOr(WorkspaceTimingSchema),
		autoAdvanceQuestionsToResearch: Schema.Boolean,
		autoAdvanceStructureOutlineToPR: Schema.Boolean,
		autoAdvanceImplementationToPR: Schema.Boolean,
	}),
	message: WorkflowSidebarSectionMessage,
}).make({
	init: () => ({ ...readSnapshot(useNewTaskFormStore.getState().form), ...readTaskSettings() }),
	update: {
		ChangedForm: ($, snapshot) => $.evolve(snapshot),
		ChangedTaskSettings: ($, settings) => $.evolve(settings),
	},
	subscriptions: () => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((snapshot) => WorkflowSidebarSectionMessage.ChangedForm(snapshot)),
			),
		),
		Subscription.make(
			'task-settings',
			zustandStream(useTaskSettingsStore).pipe(
				Stream.map(() => WorkflowSidebarSectionMessage.ChangedTaskSettings(readTaskSettings())),
			),
		),
	],
	view: (h, model) => {
		if (!model.hasForm) {
			return h.text('')
		}
		const { workflow } = model
		const { phases, edges } = graphOf(
			workflow,
			model.workspaceTiming,
			model.autoAdvanceQuestionsToResearch,
			model.autoAdvanceStructureOutlineToPR,
			model.autoAdvanceImplementationToPR,
		)

		return h.aside.class('hidden md:sticky md:top-4 md:block md:h-[calc(100vh-10rem)] md:pt-[1.95rem]').children(
			workflow !== 'freeform' && phases.length > 0
				? h.div
						.key('graph')
						.class('h-full min-h-[32rem] border border-[var(--terminal-accent)]/25 md:min-h-[44rem]')
						.onMount(
							MountReact({
								render: () =>
									createElement(WorkflowGraphLite, {
										sessions: NO_SESSIONS,
										phases,
										autoAdvanceEdges: edges,
										static: true,
										direction: 'TB',
									}),
							}),
						)
				: h.div
						.key('empty')
						.class('flex h-full min-h-[32rem] items-center justify-center md:min-h-[44rem]')
						.children(
							h.div
								.class(
									'border border-dashed border-muted-foreground/25 px-6 py-4 font-mono text-sm uppercase tracking-wide text-muted-foreground/60',
								)
								.children('No workflow'),
						),
		)
	},
})
