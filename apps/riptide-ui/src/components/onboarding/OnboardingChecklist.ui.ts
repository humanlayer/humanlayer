import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { hasBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'
import { Check, ChevronRight, Circle } from 'lucide'

import { QueryClientBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, readQueryClient } from '@/effect-ui/query.ui'
import { useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'
import { PROJECTS_V2_QUERY_KEY, projectsV2ListQuery } from '@/queries/projects-v2'

import { AgentSetupStep } from './AgentSetupStep.ui'
import { ConnectGitHubStep } from './ConnectGitHubStep.ui'
import {
	CreateFirstProjectStep,
	OnboardingProjectPicker,
	type ProjectOnboardingState,
} from './CreateFirstProjectStep.ui'
import { type CollaborationProgress, GitHubProgress } from './onboarding-progress'
import { PlanDocumentCollaborationStep } from './PlanDocumentCollaborationStep.ui'

export type OnboardingStep = 'agent' | 'project' | 'task' | 'workflow' | 'collaboration' | 'github'

export function getNextIncompleteStep({
	deviceSetupOnly,
	hasReadyAgent,
	firstTaskCompletedAt,
	firstStructuredWorkflowCompletedAt,
	projectsEnabled,
	hasUsableProject,
	collaboration,
	github,
}: {
	deviceSetupOnly: boolean | undefined
	hasReadyAgent: boolean
	firstTaskCompletedAt: number | null
	firstStructuredWorkflowCompletedAt: number | null
	projectsEnabled: boolean
	hasUsableProject: boolean
	collaboration: CollaborationProgress
	github: GitHubProgress
}): OnboardingStep | null {
	if (deviceSetupOnly || !hasReadyAgent) return 'agent'
	if (projectsEnabled && !hasUsableProject) return 'project'
	if (firstTaskCompletedAt === null) return 'task'
	if (firstStructuredWorkflowCompletedAt === null) return 'workflow'
	if (collaboration === 'incomplete') return 'collaboration'
	if (github === 'incomplete') return 'github'
	return null
}

export const OnboardingSettings = Schema.Struct({
	firstTaskCompletedAt: Schema.NullOr(Schema.Number),
	firstStructuredWorkflowCompletedAt: Schema.NullOr(Schema.Number),
	firstInboundCommentReceivedAt: Schema.NullOr(Schema.Number),
	appliedScope: Schema.NullOr(Schema.String),
})
export type OnboardingSettings = typeof OnboardingSettings.Type

type SettingsState = ReturnType<typeof useSettingsStore.getState>

export const selectOnboardingSettings = (state: SettingsState): OnboardingSettings => ({
	firstTaskCompletedAt: state.firstTaskCompletedAt,
	firstStructuredWorkflowCompletedAt: state.firstStructuredWorkflowCompletedAt,
	firstInboundCommentReceivedAt: state.firstInboundCommentReceivedAt,
	appliedScope: state._serverSettingsAppliedScope,
})

export const sameOnboardingSettings = (left: OnboardingSettings, right: OnboardingSettings) =>
	left.firstTaskCompletedAt === right.firstTaskCompletedAt &&
	left.firstStructuredWorkflowCompletedAt === right.firstStructuredWorkflowCompletedAt &&
	left.firstInboundCommentReceivedAt === right.firstInboundCommentReceivedAt &&
	left.appliedScope === right.appliedScope

export const hasReadyAgentNow = () =>
	useAgentConnectionsStore.getState().agentConnections.some((item) => item.status === 'ready')

// `useProjectOnboardingState()`'s value from a query result.
const projectOnboardingOf = (
	enabled: boolean,
	loading: boolean,
	projects: readonly ProjectV2[],
): ProjectOnboardingState => ({
	enabled,
	hasUsableProject: projects.length > 0,
	projectCount: projects.length,
	loading,
	projects,
})

// What the hook's first render saw: the settings flag and, with the flag on, whatever the query cache already held.
export const initialProjectOnboarding = (): ProjectOnboardingState => {
	const enabled = useSettingsStore.getState().projectsV2Enabled
	if (!enabled || !hasBridge(QueryClientBridge)) {
		return projectOnboardingOf(enabled, false, [])
	}
	const cached = readQueryClient().getQueryData<{ readonly projects: readonly ProjectV2[] }>(PROJECTS_V2_QUERY_KEY)
	return projectOnboardingOf(enabled, cached === undefined, cached?.projects ?? [])
}

const sameProjectOnboarding = (left: ProjectOnboardingState, right: ProjectOnboardingState) =>
	left.enabled === right.enabled && left.loading === right.loading && left.projects === right.projects

// `useProjectOnboardingState()` as a Stream of its value.
export const projectOnboardingStream = (): Stream.Stream<ProjectOnboardingState> =>
	zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
		Stream.switchMap((enabled) =>
			apiQueryStream(({ queryClient }) => ({ ...projectsV2ListQuery(queryClient), enabled })).pipe(
				Stream.map((query) => projectOnboardingOf(enabled, query.isLoading, query.data?.projects ?? [])),
			),
		),
		Stream.changesWith(sameProjectOnboarding),
	)

// `useGitHubOnboardingProgress()`: only an organization admin can install the GitHub App, so only an admin gets the step.
export const gitHubProgressStream = (): Stream.Stream<GitHubProgress> =>
	gitHubStatusStream().pipe(
		Stream.map((github): GitHubProgress => {
			if (github === null || !github.isAdmin) {
				return 'hidden'
			}
			return github.status === 'connected' ? 'complete' : 'incomplete'
		}),
		Stream.changes,
	)

export const collaborationOf = (expectedScope: string | null, settings: OnboardingSettings): CollaborationProgress => {
	if (expectedScope === null || settings.appliedScope !== expectedScope) {
		return 'pending'
	}
	return settings.firstInboundCommentReceivedAt === null ? 'incomplete' : 'complete'
}

export const OnboardingChecklistEvents = UiSchema.TaggedEnum({
	// `onCreateTask(projectId?)`.
	RequestedCreateTask: { projectId: Schema.optional(Schema.String) },
	// `(onCreateWorkflowTask ?? onCreateTask)(projectId?)`: the caller falls back to its task callback.
	RequestedCreateWorkflowTask: { projectId: Schema.optional(Schema.String) },
})

const OnboardingChecklistContentMessage = UiSchema.TaggedEnum({
	ChangedHasReadyAgent: { hasReadyAgent: Schema.Boolean },
	ChangedOnboardingSettings: { settings: OnboardingSettings },
	ChangedProjectOnboarding: { state: opaque<ProjectOnboardingState>() },
	ChangedGitHubProgress: { github: GitHubProgress },
	ToggledOnboardingStep: { step: Schema.String },
	FoundReadyAgent: {},
	ClickedCreateFirstTask: {},
	ClickedCreateWorkflowTask: {},
	RequestedCreateTaskFromProjectStep: {},
	RequestedCreateRpiTask: {},
	RequestedSelectProject: { projectId: Schema.NullOr(Schema.String) },
	CreatedProject: { project: opaque<ProjectV2>() },
})

const OnboardingChecklistContentProps = Schema.Struct({
	deviceSetupOnly: Schema.optional(Schema.Boolean),
	hasCreateTaskAction: Schema.Boolean,
	expectedScope: Schema.NullOr(Schema.String),
})

const toggled = (openSteps: ReadonlyArray<string>, step: string): ReadonlyArray<string> =>
	openSteps.includes(step) ? openSteps.filter((open) => open !== step) : [...openSteps, step]

const OnboardingChecklistContentModel = Schema.Struct({
	hasReadyAgent: Schema.Boolean,
	settings: OnboardingSettings,
	projectOnboarding: opaque<ProjectOnboardingState>(),
	github: GitHubProgress,
	openSteps: Schema.Array(Schema.String),
	createdProject: Schema.NullOr(opaque<ProjectV2>()),
	chosenProjectId: Schema.NullOr(Schema.String),
	// `useRef(hasReadyAgent)`: whether an agent was ready before the checklist showed, or the first one is already seen.
	initialConnectionCompleted: Schema.Boolean,
})

type ContentModel = typeof OnboardingChecklistContentModel.Type

// The projects the picker lists: the one just created leads while the query has not caught up with it.
const availableProjectsOf = (model: ContentModel): readonly ProjectV2[] => {
	const { createdProject, projectOnboarding } = model
	return createdProject && !projectOnboarding.projects.some((project) => project.id === createdProject.id)
		? [createdProject, ...projectOnboarding.projects]
		: projectOnboarding.projects
}

const selectedProjectIdOf = (model: ContentModel): string | null => {
	const availableProjects = availableProjectsOf(model)
	return (
		model.chosenProjectId ??
		model.createdProject?.id ??
		(availableProjects.length === 1 ? availableProjects[0]?.id : null) ??
		null
	)
}

interface ChecklistRow {
	readonly id: string
	readonly title: string
	readonly done: boolean
}

const OnboardingChecklistContent = Html.component({
	name: 'OnboardingChecklistContent',
	props: OnboardingChecklistContentProps,
	model: OnboardingChecklistContentModel,
	message: OnboardingChecklistContentMessage,
	slots: ['createTaskAction'],
	events: OnboardingChecklistEvents,
	restore: false,
}).make({
	init: ({ props }) => {
		const hasReadyAgent = hasReadyAgentNow()
		const settings = selectOnboardingSettings(useSettingsStore.getState())
		const projectOnboarding = initialProjectOnboarding()
		const github: GitHubProgress = 'hidden'
		const initialOpenStep = getNextIncompleteStep({
			deviceSetupOnly: props.deviceSetupOnly,
			hasReadyAgent,
			firstTaskCompletedAt: settings.firstTaskCompletedAt,
			firstStructuredWorkflowCompletedAt: settings.firstStructuredWorkflowCompletedAt,
			projectsEnabled: projectOnboarding.enabled,
			hasUsableProject: projectOnboarding.hasUsableProject,
			collaboration: collaborationOf(props.expectedScope, settings),
			github,
		})
		return {
			hasReadyAgent,
			settings,
			projectOnboarding,
			github,
			openSteps: initialOpenStep === null ? [] : [initialOpenStep],
			createdProject: null,
			chosenProjectId: null,
			initialConnectionCompleted: hasReadyAgent,
		}
	},
	update: {
		ChangedHasReadyAgent: ($, { hasReadyAgent }) => $.evolve({ hasReadyAgent }),
		ChangedOnboardingSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedProjectOnboarding: ($, { state }) => $.evolve({ projectOnboarding: state }),
		ChangedGitHubProgress: ($, { github }) => $.evolve({ github }),
		ToggledOnboardingStep: ($, { step }) => $.evolve({ openSteps: (openSteps) => toggled(openSteps, step) }),
		FoundReadyAgent: ($) => {
			const { deviceSetupOnly } = $.props
			const { settings, initialConnectionCompleted, projectOnboarding } = $.model
			if (deviceSetupOnly || settings.firstTaskCompletedAt !== null || initialConnectionCompleted) {
				return $.model
			}
			const nextStep = projectOnboarding.enabled && !projectOnboarding.hasUsableProject ? 'project' : 'task'
			return $.evolve({
				initialConnectionCompleted: true,
				openSteps: (openSteps) => (openSteps.includes(nextStep) ? openSteps : [...openSteps, nextStep]),
			})
		},
		ClickedCreateFirstTask: ($) =>
			$.emit(
				OnboardingChecklistEvents.RequestedCreateTask({ projectId: selectedProjectIdOf($.model) ?? undefined }),
			),
		ClickedCreateWorkflowTask: ($) =>
			$.emit(
				OnboardingChecklistEvents.RequestedCreateWorkflowTask({
					projectId: selectedProjectIdOf($.model) ?? undefined,
				}),
			),
		RequestedCreateTaskFromProjectStep: ($) =>
			$.emit(OnboardingChecklistEvents.RequestedCreateTask({ projectId: undefined })),
		RequestedCreateRpiTask: ($) =>
			$.emit(
				OnboardingChecklistEvents.RequestedCreateWorkflowTask({
					projectId: selectedProjectIdOf($.model) ?? undefined,
				}),
			),
		RequestedSelectProject: ($, { projectId }) => $.evolve({ chosenProjectId: projectId }),
		CreatedProject: ($, { project }) =>
			$.evolve({
				createdProject: project,
				chosenProjectId: project.id,
				openSteps: (openSteps) => [
					...openSteps.filter((step) => step !== 'project' && step !== 'task'),
					'task',
				],
			}),
	},
	subscriptions: () => [
		Subscription.make(
			'has-ready-agent',
			zustandStream(useAgentConnectionsStore, (state) =>
				state.agentConnections.some((item) => item.status === 'ready'),
			).pipe(
				Stream.map((hasReadyAgent) =>
					OnboardingChecklistContentMessage.ChangedHasReadyAgent({ hasReadyAgent }),
				),
			),
		),
		Subscription.make(
			'onboarding-settings',
			zustandStream(useSettingsStore, selectOnboardingSettings).pipe(
				Stream.changesWith(sameOnboardingSettings),
				Stream.map((settings) => OnboardingChecklistContentMessage.ChangedOnboardingSettings({ settings })),
			),
		),
		Subscription.make(
			'project-onboarding',
			projectOnboardingStream().pipe(
				Stream.map((state) => OnboardingChecklistContentMessage.ChangedProjectOnboarding({ state })),
			),
		),
		Subscription.make(
			'github-progress',
			gitHubProgressStream().pipe(
				Stream.map((github) => OnboardingChecklistContentMessage.ChangedGitHubProgress({ github })),
			),
		),
	],
	view: (h, model) => {
		const { deviceSetupOnly, hasCreateTaskAction, expectedScope } = h.props
		const { settings, projectOnboarding, github, openSteps, createdProject } = model
		const collaboration = collaborationOf(expectedScope, settings)
		const availableProjects = availableProjectsOf(model)
		const selectedProjectId = selectedProjectIdOf(model)
		const projectRequired = projectOnboarding.enabled && availableProjects.length > 0 && selectedProjectId === null

		const rows: ChecklistRow[] = deviceSetupOnly
			? []
			: [
					{
						id: 'task',
						title: 'Run your first task',
						done: settings.firstTaskCompletedAt !== null,
					},
					{
						id: 'workflow',
						title: 'Try a structured workflow',
						done: settings.firstStructuredWorkflowCompletedAt !== null,
					},
				]
		if (!deviceSetupOnly && projectOnboarding.enabled) {
			rows.unshift({
				id: 'project',
				title: 'Create your first project',
				done: projectOnboarding.hasUsableProject || createdProject !== null,
			})
		}
		if (!deviceSetupOnly && collaboration !== 'pending') {
			rows.push({
				id: 'collaboration',
				title: 'Collaborate on a plan document',
				done: collaboration === 'complete',
			})
		}
		if (!deviceSetupOnly && github !== 'hidden') {
			rows.push({ id: 'github', title: 'Connect GitHub', done: github === 'complete' })
		}

		// The body of a closed row is not mounted, as Radix's `CollapsibleContent` did not mount it.
		const bodyOf = (id: string) => {
			if (id === 'task') {
				return h.div.class('space-y-3').children(
					h.p.children(
						'A task is a shared home for work. It holds coding-agent sessions and shared artifacts, like plans and design documents, that teams can collaborate on together. Start with a focused task and one session, or choose a workflow to guide the work through structured steps.',
					),
					projectOnboarding.enabled && availableProjects.length > 0
						? OnboardingProjectPicker(h, {
								props: { projects: availableProjects, selectedProjectId },
								onEmit: {
									RequestedSelectProject: ({ projectId }) =>
										OnboardingChecklistContentMessage.RequestedSelectProject({ projectId }),
								},
							})
						: null,
					hasCreateTaskAction
						? h.slots.createTaskAction
						: Button(h)
								.disabled(projectRequired)
								.on('click', OnboardingChecklistContentMessage.ClickedCreateFirstTask())
								.children('Create first task'),
				)
			}
			if (id === 'workflow') {
				return h.div
					.class('space-y-3')
					.children(
						h.p.children(
							'Use Research, Plan, and Implement when the work needs more context and a written plan.',
						),
						Button(h)
							.disabled(projectRequired)
							.on('click', OnboardingChecklistContentMessage.ClickedCreateWorkflowTask())
							.children('Create a workflow task'),
					)
			}
			if (id === 'project') {
				return CreateFirstProjectStep(h, {
					props: { state: projectOnboarding, selectedProjectId },
					onEmit: {
						RequestedCreateTask: () =>
							OnboardingChecklistContentMessage.RequestedCreateTaskFromProjectStep(),
						ProjectCreated: ({ project }) => OnboardingChecklistContentMessage.CreatedProject({ project }),
						RequestedSelectProject: ({ projectId }) =>
							OnboardingChecklistContentMessage.RequestedSelectProject({ projectId }),
					},
				})
			}
			if (id === 'collaboration') {
				return PlanDocumentCollaborationStep(h, {
					props: { expanded: openSteps.includes('collaboration') },
					onEmit: {
						RequestedCreateRpiTask: () => OnboardingChecklistContentMessage.RequestedCreateRpiTask(),
					},
				})
			}
			return ConnectGitHubStep(h, { props: {} })
		}

		return h.div.class('border-y').children(
			AgentSetupStep(h, {
				props: { open: openSteps.includes('agent') },
				onEmit: {
					RequestedToggle: () => OnboardingChecklistContentMessage.ToggledOnboardingStep({ step: 'agent' }),
					FoundReadyAgent: () => OnboardingChecklistContentMessage.FoundReadyAgent(),
				},
			}),
			rows.map((row) => {
				const open = openSteps.includes(row.id)
				return Collapsible(h, {
					key: row.id,
					props: { open },
					onEmit: {
						Toggled: () => OnboardingChecklistContentMessage.ToggledOnboardingStep({ step: row.id }),
					},
					view: (collapsible) =>
						CollapsibleRoot(collapsible, h.div.class('border-t')).children(
							CollapsibleTrigger(
								collapsible,
								h.button.attr('type', 'button').class('flex w-full items-center gap-3 py-4 text-left'),
							).children(
								row.done
									? Icon(h, 'Check', Check, { class: 'size-4 text-[var(--terminal-success)]' })
									: Icon(h, 'Circle', Circle, { class: 'size-4 text-muted-foreground' }),
								h.span
									.class(
										cn(
											'flex-1 text-sm font-medium',
											row.done && 'line-through text-muted-foreground',
										),
									)
									.children(row.title),
								Icon(h, 'ChevronRight', ChevronRight, {
									class: cn('size-4 transition-transform', open && 'rotate-90'),
								}),
							),
							CollapsibleContent(
								collapsible,
								h.div.class('mb-4 bg-accent/5 px-5 py-4 text-sm leading-6 text-muted-foreground'),
							)?.children(open ? bodyOf(row.id) : undefined),
						),
				})
			}),
		)
	},
})

const OnboardingChecklistMessage = UiSchema.TaggedEnum({
	ChangedExpectedScope: { expectedScope: Schema.NullOr(Schema.String) },
	RequestedCreateTaskFromContent: { projectId: Schema.optional(Schema.String) },
	RequestedCreateWorkflowTaskFromContent: { projectId: Schema.optional(Schema.String) },
})

/**
 * The onboarding checklist. It starts over (its open steps, its chosen project) whenever the settings scope it waits for
 * changes, as the React key did. Draw it as
 * `OnboardingChecklist(h, { props: { deviceSetupOnly?, hasCreateTaskAction? }, onEmit: { RequestedCreateTask: ({ projectId }) => msg,
 * RequestedCreateWorkflowTask: ({ projectId }) => msg }, slots: { createTaskAction? } })`.
 * `createTaskAction` replaces the "Create first task" button when `hasCreateTaskAction` is true. The workflow event stands
 * for `onCreateWorkflowTask ?? onCreateTask`: the caller maps it to whichever it has.
 */
export const OnboardingChecklist = Html.component({
	name: 'OnboardingChecklist',
	props: Schema.Struct({
		deviceSetupOnly: Schema.optional(Schema.Boolean),
		hasCreateTaskAction: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ expectedScope: Schema.NullOr(Schema.String) }),
	message: OnboardingChecklistMessage,
	slots: ['createTaskAction'],
	events: OnboardingChecklistEvents,
	restore: false,
}).make({
	init: () => ({ expectedScope: useSettingsStore.getState()._serverSettingsRequestedScope }),
	update: {
		ChangedExpectedScope: ($, { expectedScope }) => $.evolve({ expectedScope }),
		RequestedCreateTaskFromContent: ($, { projectId }) =>
			$.emit(OnboardingChecklistEvents.RequestedCreateTask({ projectId })),
		RequestedCreateWorkflowTaskFromContent: ($, { projectId }) =>
			$.emit(OnboardingChecklistEvents.RequestedCreateWorkflowTask({ projectId })),
	},
	subscriptions: () => [
		Subscription.make(
			'expected-scope',
			zustandStream(useSettingsStore, (state) => state._serverSettingsRequestedScope).pipe(
				Stream.map((expectedScope) => OnboardingChecklistMessage.ChangedExpectedScope({ expectedScope })),
			),
		),
	],
	view: (h, model) =>
		OnboardingChecklistContent(h, {
			key: model.expectedScope ?? 'settings-pending',
			props: {
				deviceSetupOnly: h.props.deviceSetupOnly,
				hasCreateTaskAction: h.props.hasCreateTaskAction ?? false,
				expectedScope: model.expectedScope,
			},
			onEmit: {
				RequestedCreateTask: ({ projectId }) =>
					OnboardingChecklistMessage.RequestedCreateTaskFromContent({ projectId }),
				RequestedCreateWorkflowTask: ({ projectId }) =>
					OnboardingChecklistMessage.RequestedCreateWorkflowTaskFromContent({ projectId }),
			},
			slots: { createTaskAction: h.slots.createTaskAction },
		}),
})
