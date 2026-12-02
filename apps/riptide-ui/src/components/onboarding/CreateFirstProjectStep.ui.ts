import { Command, Component, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'
import { Archive, Check, Ellipsis, FolderGit2, Settings } from 'lucide'
import { toast } from 'sonner'

import { CreateProjectDialog } from '@/components/launcher-v3/CreateProjectDialog.ui'
import { ProjectArchiveConfirmDialog } from '@/components/projects/ProjectArchiveConfirmDialog.ui'
import { ProjectExplanation } from '@/components/projects/ProjectExplanation.ui'
import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { invalidateProjectsV2 } from '@/queries/projects-v2'

/**
 * Project onboarding completion is intentionally derived from the readable,
 * non-archived project list. It is not a historical user-settings milestone.
 */
export interface ProjectOnboardingState {
	readonly enabled: boolean
	readonly hasUsableProject: boolean
	readonly projectCount: number
	readonly loading: boolean
	readonly projects: readonly ProjectV2[]
}

const PROJECT_MENU = [
	{ value: 'configure', label: 'Configure project' },
	{ value: 'archive', label: 'Archive project' },
]

/**
 * The project rows of onboarding, each with its manage menu. Call:
 * `OnboardingProjectList(h, { projects, selectedProjectId, onSelectProject: (id) => msg, onConfigureProject: (project) => msg,
 * onArchiveProject: (project) => msg, rowExtra? })`. `rowExtra(project)` is the list of nodes drawn last in that project's row, for a
 * dialog about the project (the top layer keeps it out of the flow).
 */
export const OnboardingProjectList = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: {
		readonly projects: readonly ProjectV2[]
		readonly selectedProjectId: string | null
		readonly onSelectProject: (projectId: string) => Msg
		readonly onConfigureProject: (project: ProjectV2) => Msg
		readonly onArchiveProject: (project: ProjectV2) => Msg
		readonly rowExtra?: ((project: ProjectV2) => C) | undefined
	},
) =>
	h.div
		.class('space-y-2')
		.attr('aria-label', 'Available projects')
		.children(
			input.projects.map((project) => {
				const selected = project.id === input.selectedProjectId
				return h.div
					.key(project.id)
					.class(
						selected
							? 'flex items-center border border-accent bg-accent/10 text-foreground'
							: 'flex items-center border border-border',
					)
					.children(
						h.button
							.attrs({ type: 'button', 'aria-pressed': String(selected) })
							.on('click', () => input.onSelectProject(project.id))
							.class('flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2 text-left hover:bg-accent/10')
							.children(
								Icon(h, 'FolderGit2', FolderGit2, { class: 'mt-0.5 size-4 shrink-0 text-accent' }),
								h.span
									.class('min-w-0 flex-1')
									.children(
										h.span.class('block font-medium').children(project.name),
										h.span
											.class('block text-xs text-muted-foreground')
											.children(project.description ?? 'No description'),
									),
							),
						DropdownMenu(h, {
							key: project.id,
							props: { items: PROJECT_MENU, align: 'end' },
							onEmit: {
								RequestedOpen: () => undefined,
								RequestedClose: () => undefined,
								Picked: ({ value }) =>
									value === 'configure'
										? input.onConfigureProject(project)
										: input.onArchiveProject(project),
							},
							view: (menu) =>
								h.div.class('flex shrink-0 items-center gap-1 pr-2').children(
									h.span.class('flex size-7 items-center justify-center').children(
										selected
											? Icon(h, 'Check', Check, { class: 'size-4 text-accent' }).attrs({
													'aria-label': 'Selected',
													'aria-hidden': undefined,
												})
											: null,
									),
									DropdownMenuContent(h, menu, {
										children: [
											DropdownMenuItem(h, menu, {
												value: 'configure',
												children: [
													Icon(h, 'Settings', Settings, { class: 'size-3.5' }),
													'Configure project',
												],
											}),
											DropdownMenuItem(h, menu, {
												value: 'archive',
												class: 'text-destructive focus:text-destructive',
												children: [
													Icon(h, 'Archive', Archive, { class: 'size-3.5' }),
													'Archive project',
												],
											}),
										],
									}),
									DropdownMenuTrigger(
										menu,
										Button(h, {
											type: 'button',
											variant: 'ghost',
											size: 'icon',
											class: 'size-7 text-muted-foreground',
										}).attr('aria-label', `Manage ${project.name}`),
									).children(Icon(h, 'MoreHorizontal', Ellipsis, { class: 'size-4' })),
								),
						}),
						input.rowExtra?.(project),
					)
			}),
		)

export const OnboardingProjectPickerProps = Schema.Struct({
	projects: opaque<readonly ProjectV2[]>(),
	selectedProjectId: Schema.NullOr(Schema.String),
})

export const OnboardingProjectPickerModel = Schema.Struct({
	archiveTarget: Schema.NullOr(opaque<ProjectV2>()),
	// `archiveMutation.isPending`.
	pending: Schema.Boolean,
})

const OnboardingProjectPickerMessage = UiSchema.TaggedEnum({
	ClickedProject: { projectId: Schema.String },
	RequestedConfigureProject: {},
	RequestedArchiveProject: { project: opaque<ProjectV2>() },
	ConfirmedArchive: {},
	CancelledArchive: {},
	SucceededArchiveProject: { projectId: Schema.String },
	FailedArchiveProject: {},
})

export const OnboardingProjectPickerEvents = UiSchema.TaggedEnum({
	RequestedSelectProject: { projectId: Schema.NullOr(Schema.String) },
})

const OpenProjectSettings = Command.make('app/onboarding/OpenProjectSettings', {}, () =>
	navigate({ to: '/settings/projects' }).pipe(Effect.as(Component.noop)),
)

const ArchiveProject = Command.make(
	'app/onboarding/ArchiveProject',
	{ args: { projectId: Schema.String } },
	({ projectId }) =>
		mutate(readApi().queryClient.projects.v2.archive.mutationOptions(), { projectId, archived: true }).pipe(
			Effect.match({
				onSuccess: () => OnboardingProjectPickerMessage.SucceededArchiveProject({ projectId }),
				onFailure: () => OnboardingProjectPickerMessage.FailedArchiveProject(),
			}),
		),
)

// `await refresh(); toast.success(...)`, and the same error toast as a failed archive when the refresh fails.
const RefreshAfterArchive = Command.make('app/onboarding/RefreshAfterArchive', {}, () =>
	Effect.tryPromise(() => invalidateProjectsV2(readQueryClient())).pipe(
		Effect.andThen(Effect.sync(() => toast.success('Project archived'))),
		Effect.catchCause(() => Effect.sync(() => toast.error('Failed to archive project'))),
		Effect.as(Component.noop),
	),
)

const ToastArchiveFailed = Command.make('app/onboarding/ToastArchiveFailed', {}, () =>
	Effect.sync(() => toast.error('Failed to archive project')).pipe(Effect.as(Component.noop)),
)

/**
 * The project list with its archive confirmation. Draw it as
 * `OnboardingProjectPicker(h, { props: { projects, selectedProjectId }, onEmit: { RequestedSelectProject: ({ projectId }) => msg } })`.
 * The confirmation dialog is drawn inside the row of the project it is about, as the top layer keeps it out of the flow.
 */
export const OnboardingProjectPicker = Html.component({
	name: 'OnboardingProjectPicker',
	props: OnboardingProjectPickerProps,
	model: OnboardingProjectPickerModel,
	message: OnboardingProjectPickerMessage,
	events: OnboardingProjectPickerEvents,
	restore: false,
}).make({
	init: () => ({ archiveTarget: null, pending: false }),
	update: {
		ClickedProject: ($, { projectId }) =>
			$.emit(OnboardingProjectPickerEvents.RequestedSelectProject({ projectId })),
		RequestedConfigureProject: ($) => $.run(OpenProjectSettings.make({})),
		RequestedArchiveProject: ($, { project }) => $.evolve({ archiveTarget: project }),
		ConfirmedArchive: ($) => {
			const target = $.model.archiveTarget
			if (target === null || $.model.pending) {
				return $.model
			}
			return $.evolve({ pending: true }).run(ArchiveProject.make({ projectId: target.id }))
		},
		CancelledArchive: ($) => ($.model.pending ? $.model : $.evolve({ archiveTarget: null })),
		SucceededArchiveProject: ($, { projectId }) => {
			const cleared = $.evolve({ archiveTarget: null, pending: false })
			return projectId === $.props.selectedProjectId
				? cleared
						.emit(OnboardingProjectPickerEvents.RequestedSelectProject({ projectId: null }))
						.run(RefreshAfterArchive.make({}))
				: cleared.run(RefreshAfterArchive.make({}))
		},
		FailedArchiveProject: ($) => $.evolve({ pending: false }).run(ToastArchiveFailed.make({})),
	},
	view: (h, model) => {
		const { projects, selectedProjectId } = h.props
		const target = model.archiveTarget
		return OnboardingProjectList(h, {
			projects,
			selectedProjectId,
			onSelectProject: (projectId) => OnboardingProjectPickerMessage.ClickedProject({ projectId }),
			onConfigureProject: () => OnboardingProjectPickerMessage.RequestedConfigureProject(),
			onArchiveProject: (project) => OnboardingProjectPickerMessage.RequestedArchiveProject({ project }),
			rowExtra: (project) => [
				target !== null && target.id === project.id
					? ProjectArchiveConfirmDialog(h, {
							props: { projectName: target.name, pending: model.pending },
							onEmit: {
								Confirmed: () => OnboardingProjectPickerMessage.ConfirmedArchive(),
								Cancelled: () => OnboardingProjectPickerMessage.CancelledArchive(),
							},
						})
					: null,
			],
		})
	},
})

export const CreateFirstProjectStepProps = Schema.Struct({
	state: opaque<ProjectOnboardingState>(),
	selectedProjectId: Schema.NullOr(Schema.String),
})

const CreateFirstProjectStepMessage = UiSchema.TaggedEnum({
	ClickedCreateProject: {},
	ClickedCreateTask: {},
	RequestedCloseCreateProjectDialog: {},
	CreatedProjectInDialog: { project: opaque<ProjectV2>() },
	RequestedSelectProjectPicker: { projectId: Schema.NullOr(Schema.String) },
})

export const CreateFirstProjectStepEvents = UiSchema.TaggedEnum({
	RequestedCreateTask: {},
	ProjectCreated: { project: opaque<ProjectV2>() },
	RequestedSelectProject: { projectId: Schema.NullOr(Schema.String) },
})

/**
 * The onboarding step that picks or creates the first project. Draw it as
 * `CreateFirstProjectStep(h, { props: { state, selectedProjectId }, onEmit: { RequestedCreateTask, ProjectCreated: ({ project }) => msg,
 * RequestedSelectProject: ({ projectId }) => msg } })`.
 */
export const CreateFirstProjectStep = Html.component({
	name: 'CreateFirstProjectStep',
	props: CreateFirstProjectStepProps,
	model: Schema.Struct({ createProjectOpen: Schema.Boolean }),
	message: CreateFirstProjectStepMessage,
	events: CreateFirstProjectStepEvents,
	restore: false,
}).make({
	init: () => ({ createProjectOpen: false }),
	update: {
		ClickedCreateProject: ($) => $.evolve({ createProjectOpen: true }),
		ClickedCreateTask: ($) => $.emit(CreateFirstProjectStepEvents.RequestedCreateTask()),
		RequestedCloseCreateProjectDialog: ($) => $.evolve({ createProjectOpen: false }),
		CreatedProjectInDialog: ($, { project }) => $.emit(CreateFirstProjectStepEvents.ProjectCreated({ project })),
		RequestedSelectProjectPicker: ($, { projectId }) =>
			$.emit(CreateFirstProjectStepEvents.RequestedSelectProject({ projectId })),
	},
	view: (h, model) => {
		const { state, selectedProjectId } = h.props
		if (state.loading) {
			return h.p.children('Checking available projects…')
		}
		if (state.hasUsableProject) {
			return h.div.class('space-y-3').children(
				OnboardingProjectPicker(h, {
					props: { projects: state.projects, selectedProjectId },
					onEmit: {
						RequestedSelectProject: ({ projectId }) =>
							CreateFirstProjectStepMessage.RequestedSelectProjectPicker({ projectId }),
					},
				}),
			)
		}
		return h.div.class('space-y-3').children(
			...ProjectExplanation(h),
			h.div
				.class('flex flex-wrap gap-2')
				.children(
					Button(h, {})
						.on('click', CreateFirstProjectStepMessage.ClickedCreateProject())
						.children('Create a project'),
					Button(h, { variant: 'ghost' })
						.on('click', CreateFirstProjectStepMessage.ClickedCreateTask())
						.children('Use a directory instead'),
				),
			CreateProjectDialog(h, {
				props: { open: model.createProjectOpen },
				onEmit: {
					RequestedClose: () => CreateFirstProjectStepMessage.RequestedCloseCreateProjectDialog(),
					Created: ({ project }) => CreateFirstProjectStepMessage.CreatedProjectInDialog({ project }),
				},
			}),
		)
	},
})
