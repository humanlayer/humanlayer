import { Command, Component, Subscription, UiSchema, Validation } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { DiscoveredGitRepository } from '@humanlayer/riptide-electron-rpc'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Option, Predicate, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { getHostId as getDesktopHostId } from '@/integrations/desktop/host'
import { discoverGitRepositories as discoverGitRepositoriesOnDesktop } from '@/integrations/desktop/repository-discovery'
import { isDesktop } from '@/lib/utils'

import { ProjectRepositoryEditor, ProjectRepositoryEditorProps } from './ProjectRepositoryEditor.ui'
import {
	ProjectRepositoryPicker,
	ProjectRepositoryPickerContent,
	ProjectRepositoryPickerProps,
	ProjectRepositoryPickerTrigger,
	type ProjectRepositorySelection,
} from './ProjectRepositoryPicker.ui'

export interface ProjectCreatorSubmission {
	readonly name: string
	readonly description: string | null
	readonly private: boolean
	readonly hostId?: string
	readonly repositoryPaths?: Record<string, string>
	readonly repositories: Array<{
		remoteUrl: string
		repositoryIdentity: string
		defaultBranch: string
		default: boolean
		autoPushBranch: boolean
		copyGlobs: string[]
		setupCommand?: string
	}>
}

type Discover = (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>>

const RepositoryDraftSchema = ProjectRepositoryEditorProps.fields.repository
type RepositoryDraft = typeof RepositoryDraftSchema.Type

const RepositoryField = Schema.Literals([
	'remoteUrl',
	'defaultBranch',
	'autoPushBranch',
	'copyGlobsText',
	'setupCommand',
])

// The form's rules: the name is required, and not only spaces, once it was edited or a submit was tried.
const CreatorValidation = Validation.make(
	{
		name: {
			required: 'Project name is required',
			rules: [[(name: string) => name.trim().length > 0, 'Project name is required']],
		},
		description: {},
		visibleToOrganization: { value: Schema.Boolean },
	},
	{ mode: 'onChange' },
)

const RepositoryRow = Schema.Struct({
	// The `useFieldArray` id: it names the row among its siblings.
	id: Schema.Number,
	repository: RepositoryDraftSchema,
	// The fields the user changed: a field shows its error once it was edited, or a submit was tried.
	edited: Schema.Array(RepositoryField),
})
type Row = typeof RepositoryRow.Type

export const ProjectCreatorProps = Schema.Struct({
	// Awaited; a rejection shows the failure toast and keeps the form.
	onCreate: opaque<(submission: ProjectCreatorSubmission) => Promise<void>>(),
	// `onCancel` was passed: the Cancel button is drawn.
	hasCancel: Schema.Boolean,
	pending: Schema.Boolean,
	// `formRef.current.requestSubmit()`: the form submits each time this number grows.
	submitRequests: Schema.optional(Schema.Number),
	discoverRepositories: Schema.optional(opaque<Discover>()),
	getLocalHostId: Schema.optional(opaque<() => Promise<string | null>>()),
	githubRepositories: Schema.optional(ProjectRepositoryPickerProps.fields.githubRepositories),
	githubRepositoriesLoading: Schema.optional(Schema.Boolean),
	githubError: Schema.optional(Schema.String),
	githubConnected: Schema.optional(Schema.Boolean),
})
type Props = typeof ProjectCreatorProps.Type

// The React callbacks: `onCancel()` and `onSubmittingChange(submitting)`.
export const ProjectCreatorEvents = UiSchema.TaggedEnum({
	RequestedCancel: {},
	ChangedSubmitting: { submitting: Schema.Boolean },
})

const TextField = Schema.Literals(['remoteUrl', 'defaultBranch', 'copyGlobsText', 'setupCommand'])

export const ProjectCreatorMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	UpdatedDescription: { value: Schema.String },
	ToggledVisibleToOrganization: { checked: Schema.Boolean },
	SelectedRepository: { repository: opaque<ProjectRepositorySelection>() },
	ClickedMakeDefault: { id: Schema.Number },
	ClickedRemove: { id: Schema.Number },
	UpdatedRepositoryText: { id: Schema.Number, field: TextField, value: Schema.String },
	ToggledAutoPushBranch: { id: Schema.Number, checked: Schema.Boolean },
	SubmittedForm: {},
	ClickedCancel: {},
	ChangedSubmitRequests: { count: Schema.Number },
	FinishedSubmit: { created: Schema.Boolean },
})
const Msg = ProjectCreatorMessage

const CreatorModel = Schema.Struct({
	form: CreatorValidation.State,
	rows: Schema.Array(RepositoryRow),
	nextRowId: Schema.Number,
	// A repository was added or removed: the list's own errors show.
	repositoriesEdited: Schema.Boolean,
	// `form.formState.isSubmitting` and the `submitting` ref: a create is in flight.
	submitting: Schema.Boolean,
	handledSubmitRequests: Schema.Number,
})
type Model = typeof CreatorModel.Type

const initialModel = (nextRowId: number, handledSubmitRequests: number): Model => ({
	form: CreatorValidation.init({ name: '', description: '', visibleToOrganization: false }),
	rows: [],
	nextRowId,
	repositoriesEdited: false,
	submitting: false,
	handledSubmitRequests,
})

const NotifyUnsupportedRemote = Command.make(
	'app/projects/NotifyUnsupportedRepositoryRemote',
	{ args: { remoteUrl: Schema.String } },
	({ remoteUrl }) =>
		Effect.sync(() => {
			toast.error(`Unsupported Git remote URL: ${remoteUrl}`)
		}).pipe(Effect.as(Component.noop)),
)

interface SubmitInput {
	readonly name: string
	readonly description: string
	readonly visibleToOrganization: boolean
	readonly repositories: ReadonlyArray<RepositoryDraft>
	readonly onCreate: (submission: ProjectCreatorSubmission) => Promise<void>
	readonly getLocalHostId: () => Promise<string | null>
}

// `submit` of the React form, after its validation passed. Resolves true when the project was created and the form is to start over.
const submitProject = async (input: SubmitInput, isMounted: () => boolean): Promise<boolean> => {
	const { name, description, visibleToOrganization, repositories: staged, onCreate, getLocalHostId } = input
	try {
		const repositories = staged.map((entry) => {
			const repositoryIdentity = normalizeRepositoryIdentity(entry.remoteUrl)
			if (!repositoryIdentity) {
				throw new Error('Unsupported Git remote URL')
			}
			return { ...entry, repositoryIdentity }
		})
		const hasLocalPaths = staged.some((entry) => entry.path !== null)
		const hostId = hasLocalPaths ? await getLocalHostId().catch(() => null) : null
		if (!isMounted()) {
			return false
		}
		if (hasLocalPaths && !hostId) {
			toast.error('Saving local repository folders requires the local desktop host')
			return false
		}
		const project = {
			name,
			description: description.trim() || null,
			private: !visibleToOrganization,
			repositories: repositories.map((entry) => {
				const repository: ProjectCreatorSubmission['repositories'][number] = {
					remoteUrl: entry.remoteUrl,
					repositoryIdentity: entry.repositoryIdentity,
					defaultBranch: entry.defaultBranch.trim(),
					default: entry.default,
					autoPushBranch: entry.autoPushBranch,
					copyGlobs: entry.copyGlobsText
						.split('\n')
						.map((glob) => glob.trim())
						.filter(Boolean),
				}
				if (entry.setupCommand.trim()) {
					repository.setupCommand = entry.setupCommand
				}
				return repository
			}),
		}
		if (hostId) {
			await onCreate({
				...project,
				hostId,
				repositoryPaths: Object.fromEntries(
					repositories.flatMap((entry) =>
						entry.path === null ? [] : [[entry.repositoryIdentity, entry.path]],
					),
				),
			})
		} else {
			await onCreate(project)
		}
	} catch {
		toast.error('Failed to create project')
		return false
	}
	return isMounted()
}

const SubmitProject = Command.make(
	'app/projects/SubmitProject',
	{
		args: {
			name: Schema.String,
			description: Schema.String,
			visibleToOrganization: Schema.Boolean,
			repositories: Schema.Array(RepositoryDraftSchema),
			onCreate: opaque<SubmitInput['onCreate']>(),
			getLocalHostId: opaque<SubmitInput['getLocalHostId']>(),
		},
	},
	(input) =>
		// The signal aborts when the component goes away: React's `mounted` ref.
		Effect.tryPromise((signal) => submitProject(input, () => !signal.aborted)).pipe(
			Effect.match({
				onSuccess: (created) => Msg.FinishedSubmit({ created }),
				onFailure: () => Msg.FinishedSubmit({ created: false }),
			}),
		),
)

const identityOf = (repository: RepositoryDraft) => normalizeRepositoryIdentity(repository.remoteUrl)

interface RowErrors {
	readonly remoteUrl?: string
	readonly defaultBranch?: string
}

// The zod schema's rules for one repository row, by field.
const rowErrors = (rows: ReadonlyArray<Row>, index: number): RowErrors => {
	const repository = rows[index]?.repository
	if (repository === undefined) {
		return {}
	}
	const identity = identityOf(repository)
	const duplicate =
		identity !== undefined && rows.slice(0, index).some((row) => identityOf(row.repository) === identity)
	const remoteUrl = identity
		? duplicate
			? 'This repository is already in the project'
			: undefined
		: 'Unsupported Git remote URL'
	const defaultBranch = repository.defaultBranch.trim() ? undefined : 'Default branch is required'
	return { remoteUrl, defaultBranch }
}

const rootError = (rows: ReadonlyArray<Row>) => {
	if (rows.length === 0) {
		return 'Add at least one repository'
	}
	return rows.filter((row) => row.repository.default).length === 1 ? undefined : 'Choose one default repository'
}

const rowsValid = (rows: ReadonlyArray<Row>) =>
	rootError(rows) === undefined &&
	rows.every((_, index) => {
		const errors = rowErrors(rows, index)
		return errors.remoteUrl === undefined && errors.defaultBranch === undefined
	})

const mapRow = (model: Model, id: number, change: (row: Row) => Row): Model => ({
	...model,
	rows: model.rows.map((row) => (row.id === id ? change(row) : row)),
})

const editRow = (row: Row, field: typeof RepositoryField.Type, repository: RepositoryDraft): Row => ({
	...row,
	repository,
	edited: row.edited.includes(field) ? row.edited : [...row.edited, field],
})

// `form.handleSubmit(submit)`: a failed validation shows every error, a passed one starts the create.
type SubmitStep = Component.Update<Model, typeof ProjectCreatorMessage.Type, typeof ProjectCreatorEvents.Type, Props>

const attemptSubmit = ($: SubmitStep, handledSubmitRequests: number) => {
	const form = CreatorValidation.submit($.model.form)
	const model = { ...$.model, form, handledSubmitRequests }
	const validated = CreatorValidation.validate(form)
	if (Option.isNone(validated.value) || !rowsValid(model.rows)) {
		return $.set(model)
	}
	if ($.props.pending || model.submitting) {
		return $.set(model)
	}
	const { name, description, visibleToOrganization } = form.values
	return $.set({ ...model, submitting: true })
		.emit(ProjectCreatorEvents.ChangedSubmitting({ submitting: true }))
		.run(
			SubmitProject.make({
				name: name.trim(),
				description,
				visibleToOrganization,
				repositories: model.rows.map((row) => row.repository),
				onCreate: $.props.onCreate,
				getLocalHostId: $.props.getLocalHostId ?? getDesktopHostId,
			}),
		)
}

const ProjectCreatorDef = Html.component({
	name: 'ProjectCreator',
	props: ProjectCreatorProps,
	model: CreatorModel,
	message: ProjectCreatorMessage,
	events: ProjectCreatorEvents,
	restore: false,
})

// `ProjectCreator(h, { props: { onCreate, hasCancel, pending, ... }, onEmit: { RequestedCancel, ChangedSubmitting: ({ submitting }) } })`.
// There is no `formRef`: bump `submitRequests` to submit the form. `repositoryPickerPortalContainer` has no counterpart: the popup is in the top layer.
export const ProjectCreator = ProjectCreatorDef.make({
	init: ($) => initialModel(0, $.props.submitRequests ?? 0),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ form: (form) => CreatorValidation.change(form, 'name', value) }),
		UpdatedDescription: ($, { value }) =>
			$.evolve({ form: (form) => CreatorValidation.change(form, 'description', value) }),
		ToggledVisibleToOrganization: ($, { checked }) =>
			$.evolve({ form: (form) => CreatorValidation.change(form, 'visibleToOrganization', checked) }),
		SelectedRepository: ($, { repository }) => {
			const identity = normalizeRepositoryIdentity(repository.remoteUrl)
			if (!identity) {
				return $.run(NotifyUnsupportedRemote.make({ remoteUrl: repository.remoteUrl }))
			}
			if ($.model.rows.some((row) => identityOf(row.repository) === identity)) {
				return $.model
			}
			const row: Row = {
				id: $.model.nextRowId,
				repository: {
					path: repository.path,
					remoteUrl: repository.remoteUrl,
					remotes: repository.remotes.map((remote) => ({ ...remote })),
					defaultBranch: repository.defaultBranch,
					default: $.model.rows.length === 0,
					copyGlobsText: '',
					setupCommand: '',
					autoPushBranch: false,
				},
				edited: [],
			}
			return $.evolve({
				rows: (rows) => [...rows, row],
				nextRowId: (next) => next + 1,
				repositoriesEdited: true,
			})
		},
		ClickedMakeDefault: ($, { id }) =>
			$.evolve({
				rows: (rows) =>
					rows.map((row) => ({ ...row, repository: { ...row.repository, default: row.id === id } })),
			}),
		ClickedRemove: ($, { id }) => {
			const removed = $.model.rows.find((row) => row.id === id)
			const remaining = $.model.rows.filter((row) => row.id !== id)
			const promote = removed?.repository.default === true && remaining.length > 0
			return $.evolve({
				rows: remaining.map((row, index) =>
					promote && index === 0 ? { ...row, repository: { ...row.repository, default: true } } : row,
				),
				repositoriesEdited: true,
			})
		},
		UpdatedRepositoryText: ($, { id, field, value }) =>
			$.set(mapRow($.model, id, (row) => editRow(row, field, { ...row.repository, [field]: value }))),
		ToggledAutoPushBranch: ($, { id, checked }) =>
			$.set(
				mapRow($.model, id, (row) =>
					editRow(row, 'autoPushBranch', { ...row.repository, autoPushBranch: checked }),
				),
			),
		SubmittedForm: ($) => attemptSubmit($, $.model.handledSubmitRequests),
		ClickedCancel: ($) => ($.model.submitting ? $.model : $.emit(ProjectCreatorEvents.RequestedCancel())),
		ChangedSubmitRequests: ($, { count }) =>
			count === $.model.handledSubmitRequests ? $.model : attemptSubmit($, count),
		FinishedSubmit: ($, { created }) => {
			const model = created
				? initialModel($.model.nextRowId, $.model.handledSubmitRequests)
				: { ...$.model, submitting: false }
			return $.set(model).emit(ProjectCreatorEvents.ChangedSubmitting({ submitting: false }))
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('submit-requests', [props.submitRequests ?? 0], ([count]) =>
			Stream.make(Msg.ChangedSubmitRequests({ count })),
		),
	],
	view: (h, model) => {
		const props: Props = h.props
		const { form, rows, repositoriesEdited, submitting } = model
		const busy = props.pending || submitting
		const { fields } = CreatorValidation.validate(form)
		const showRoot = repositoriesEdited || form.submitted
		const root = showRoot ? rootError(rows) : undefined
		const stagedIdentities = new Set(rows.map((row) => identityOf(row.repository) ?? ''))

		const textField = (name: 'name' | 'description') => {
			const field = fields[name]
			const error = Predicate.isTagged(field, 'Invalid') ? field.errors[0] : undefined
			return Field(h, { class: 'gap-1' })
				.attr('data-invalid', String(error !== undefined))
				.children(
					FieldLabel(h, { class: 'text-xs' })
						.attr('for', `project-creator-${name}`)
						.children(name === 'name' ? 'Project name' : 'Description'),
					Input(h, { class: 'h-7 px-2 py-1 text-xs md:text-xs' })
						.attrs({
							id: `project-creator-${name}`,
							name,
							'aria-invalid': String(error !== undefined),
							placeholder: name === 'description' ? 'What is this project for? (optional)' : undefined,
						})
						.value(form.values[name])
						.disabled(busy)
						.on('input', ({ value }) =>
							name === 'name' ? Msg.UpdatedName({ value }) : Msg.UpdatedDescription({ value }),
						),
					error === undefined ? undefined : FieldError(h, { errors: [{ message: error }] }),
				)
		}

		const editor = (row: Row, index: number) => {
			const errors = rowErrors(rows, index)
			const shown = (field: typeof RepositoryField.Type, message: string | undefined) =>
				form.submitted || row.edited.includes(field) ? message : undefined
			return ProjectRepositoryEditor(h, {
				key: String(row.id),
				props: {
					index,
					repository: row.repository,
					errors: {
						remoteUrl: shown('remoteUrl', errors.remoteUrl),
						defaultBranch: shown('defaultBranch', errors.defaultBranch),
					},
					removable: true,
					disabled: busy,
				},
				onEmit: {
					RequestedMakeDefault: () => Msg.ClickedMakeDefault({ id: row.id }),
					RequestedRemove: () => Msg.ClickedRemove({ id: row.id }),
					ChangedRemoteUrl: ({ url }) =>
						Msg.UpdatedRepositoryText({ id: row.id, field: 'remoteUrl', value: url }),
					ChangedDefaultBranch: ({ value }) =>
						Msg.UpdatedRepositoryText({ id: row.id, field: 'defaultBranch', value }),
					ChangedAutoPushBranch: ({ checked }) => Msg.ToggledAutoPushBranch({ id: row.id, checked }),
					ChangedCopyGlobsText: ({ value }) =>
						Msg.UpdatedRepositoryText({ id: row.id, field: 'copyGlobsText', value }),
					ChangedSetupCommand: ({ value }) =>
						Msg.UpdatedRepositoryText({ id: row.id, field: 'setupCommand', value }),
					BlurredField: () => undefined,
				},
			})
		}

		return h.form
			.class('min-w-0 space-y-3')
			.on('submit', Msg.SubmittedForm(), { preventDefault: true })
			.children(
				h.div.class('grid gap-3 sm:grid-cols-2').children(textField('name'), textField('description')),
				ProjectRepositoryPicker(h, {
					props: {
						githubRepositories: props.githubRepositories ?? [],
						githubRepositoriesLoading: props.githubRepositoriesLoading ?? false,
						githubError: props.githubError,
						githubConnected: props.githubConnected,
						discoverRepositories: props.discoverRepositories ?? discoverGitRepositoriesOnDesktop,
						stagedIdentities,
						disabled: busy,
					},
					onEmit: { Selected: ({ repository }) => Msg.SelectedRepository({ repository }) },
					view: (picker) =>
						h.section
							.attr('aria-label', 'Project repositories')
							.class('min-w-0 space-y-2')
							.children(
								h.div.children(
									h.h2.class('text-sm font-semibold').children('Repositories'),
									h.p
										.class('text-xs text-muted-foreground')
										.children(
											isDesktop()
												? 'Find repositories already on your computer or choose from your organization’s GitHub repositories.'
												: 'Choose from your organization’s GitHub repositories or enter a Git remote. Local folder discovery is available in the desktop app only.',
										),
								),
								ProjectRepositoryPickerContent(h, picker),
								ProjectRepositoryPickerTrigger(h, picker),
								rows.length === 0
									? h.p
											.class('text-xs text-muted-foreground')
											.children(
												'Choose a repository to configure its branch, files to copy, and setup command.',
											)
									: undefined,
								FieldError(h, { errors: [root === undefined ? undefined : { message: root }] }),
								rows.map(editor),
							),
				}),
				h.div.class('space-y-3 border-t border-border/50 pt-3').children(
					Field(h, { orientation: 'horizontal', class: 'w-auto gap-2' }).children(
						Checkbox(h, {
							key: 'visible',
							id: 'project-creator-visible',
							name: 'visibleToOrganization',
							checked: form.values.visibleToOrganization,
							disabled: busy,
							onCheckedChange: (checked) => Msg.ToggledVisibleToOrganization({ checked }),
						}),
						FieldLabel(h, { class: 'cursor-pointer text-xs text-muted-foreground' })
							.attr('for', 'project-creator-visible')
							.children('Visible to the rest of your organization'),
					),
					h.div.class('flex items-center gap-2').children(
						Button(h, { type: 'submit', size: 'sm' })
							.disabled(busy || rows.length === 0)
							.children(
								busy ? 'Creating...' : 'Create project',
								' ',
								KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER'),
							),
						props.hasCancel
							? Button(h, { type: 'button', size: 'sm', variant: 'ghost' })
									.disabled(busy)
									.on('click', Msg.ClickedCancel())
									.children('Cancel')
							: undefined,
					),
				),
			)
	},
})
