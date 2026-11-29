import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { normalizeRepositoryIdentity, repositoryNameFromIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { SettingsGroup } from '@/minimalist/components/SettingsControls.ui'
import type { HostView } from '@/minimalist/lib/data'
import { hostViewsStream } from '@/minimalist/lib/data.ui'
import { ActionState, canRunAction, idleAction, settledAction, startedAction } from '@/minimalist/lib/use-action.ui'
import { invalidateProjectsV2 } from '@/queries/projects-v2'

type HostsRead = { readonly hosts: HostView[]; readonly isReady: boolean }

type CreateProjectInput = Parameters<ReturnType<typeof readApi>['client']['projects']['v2']['create']>[0]

const ADD_FAILURE = 'Could not add the project. Check the remote and try again.'

export const AddProjectPageEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const AddProjectPageMessage = UiSchema.TaggedEnum({
	ChangedHosts: { read: opaque<HostsRead>() },
	UpdatedRemote: { value: Schema.String },
	UpdatedName: { value: Schema.String },
	UpdatedBranch: { value: Schema.String },
	PickedHost: { hostId: Schema.String },
	UpdatedPath: { value: Schema.String },
	UpdatedCopy: { value: Schema.String },
	UpdatedSetup: { value: Schema.String },
	ToggledShared: { checked: Schema.Boolean },
	SubmittedForm: {},
	PressedSubmitShortcut: {},
	ClickedCancel: {},
	SucceededCreateProject: { projectId: Schema.String, name: Schema.String },
	FailedCreateProject: {},
})

// `autoFocus` on the repository field.
export const FocusRepositoryInput = Mount.make('FocusRepositoryInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

export const CreateProject = Command.make(
	'app/minimalist/CreateProject',
	{ args: { input: opaque<CreateProjectInput>() } },
	({ input }) =>
		Effect.gen(function* () {
			const { project } = yield* Effect.tryPromise(() => readApi().client.projects.v2.create(input))
			yield* Effect.tryPromise(() => invalidateProjectsV2(readQueryClient()))
			return project
		}).pipe(
			Effect.match({
				onSuccess: (project) =>
					AddProjectPageMessage.SucceededCreateProject({ projectId: project.id, name: project.name }),
				onFailure: () => AddProjectPageMessage.FailedCreateProject(),
			}),
		),
)

export const GoToProject = Command.make(
	'app/minimalist/GoToProject',
	{ args: { projectId: Schema.String } },
	({ projectId }) => navigate({ to: '/', search: { project: projectId } }).pipe(Effect.as(Component.noop)),
)

export const GoToProjectSettings = Command.make('app/minimalist/GoToProjectSettings', {}, () =>
	navigate({ to: '/settings/projects' }).pipe(Effect.as(Component.noop)),
)

type Form = {
	readonly remote: string
	readonly name: string
	readonly branch: string
	readonly hostId: string | null
	readonly path: string
	readonly copy: string
	readonly setup: string
	readonly shared: boolean
	readonly hosts: HostsRead
}

// What the page works out from the fields: the repository, its default name, the host chosen, and whether it can be added.
const readForm = (form: Form) => {
	const identity = normalizeRepositoryIdentity(form.remote)
	const derivedName = identity ? repositoryNameFromIdentity(identity) : ''
	const { hosts } = form.hosts
	const host =
		hosts.find((entry) => entry.host.host_id === form.hostId) ??
		hosts.find((entry) => entry.online) ??
		hosts[0] ??
		null
	const remoteError = form.remote.trim() && !identity ? 'Use a Git remote such as git@github.com:acme/app.git' : null
	const ready = Boolean(identity && form.branch.trim() && (form.name.trim() || derivedName))
	return { identity, derivedName, host, remoteError, ready }
}

const createInput = (form: Form): CreateProjectInput | null => {
	const { identity, derivedName, host, ready } = readForm(form)
	if (!identity || !ready) {
		return null
	}
	return {
		name: form.name.trim() || derivedName,
		private: !form.shared,
		repositories: [
			{
				remoteUrl: form.remote.trim(),
				repositoryIdentity: identity,
				defaultBranch: form.branch.trim(),
				default: true,
				autoPushBranch: false,
				copyGlobs: form.copy
					.split(',')
					.map((glob) => glob.trim())
					.filter(Boolean),
				setupCommand: form.setup.trim() || undefined,
			},
		],
		hostId: host && form.path.trim() ? host.host.host_id : undefined,
		repositoryPaths: host && form.path.trim() ? { [identity]: form.path.trim() } : undefined,
	}
}

const Field = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: {
		readonly label: string
		readonly hint?: string | undefined
		readonly error?: boolean | undefined
		readonly children: C
	},
) =>
	h.label
		.class('frow')
		.children(
			h.span
				.class('l')
				.children(
					h.b.children(input.label),
					input.hint ? h.span.class(input.error ? 'err' : undefined).children(input.hint) : null,
				),
			input.children,
		)

/**
 * One repository, where it already lives, and what each worktree needs. More
 * repositories and per-host paths live in the project's settings afterwards.
 */
export const AddProjectPage = Html.component({
	name: 'MinimalistAddProjectPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		hosts: opaque<HostsRead>(),
		remote: Schema.String,
		name: Schema.String,
		branch: Schema.String,
		hostId: Schema.NullOr(Schema.String),
		path: Schema.String,
		copy: Schema.String,
		setup: Schema.String,
		shared: Schema.Boolean,
		action: ActionState,
	}),
	message: AddProjectPageMessage,
	events: AddProjectPageEvents,
}).make({
	init: () => ({
		hosts: { hosts: [], isReady: false },
		remote: '',
		name: '',
		branch: 'main',
		hostId: null,
		path: '',
		copy: '',
		setup: '',
		shared: false,
		action: idleAction,
	}),
	update: {
		ChangedHosts: ($, { read }) => $.evolve({ hosts: read }),
		UpdatedRemote: ($, { value }) => $.evolve({ remote: value }),
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		UpdatedBranch: ($, { value }) => $.evolve({ branch: value }),
		PickedHost: ($, { hostId }) => $.evolve({ hostId }),
		UpdatedPath: ($, { value }) => $.evolve({ path: value }),
		UpdatedCopy: ($, { value }) => $.evolve({ copy: value }),
		UpdatedSetup: ($, { value }) => $.evolve({ setup: value }),
		ToggledShared: ($, { checked }) => $.evolve({ shared: checked }),
		SubmittedForm: ($) => {
			const input = createInput($.model)
			return input && canRunAction($.model.action)
				? $.evolve({ action: startedAction }).run(CreateProject.make({ input }))
				: $.model
		},
		PressedSubmitShortcut: ($) => {
			const input = createInput($.model)
			return input && canRunAction($.model.action)
				? $.evolve({ action: startedAction }).run(CreateProject.make({ input }))
				: $.model
		},
		ClickedCancel: ($) => $.run(GoToProjectSettings.make({})),
		SucceededCreateProject: ($, { projectId, name }) =>
			$.evolve({ action: settledAction('toast', true, ADD_FAILURE) })
				.emit(AddProjectPageEvents.RequestedToast({ text: `Added ${name}` }))
				.run(GoToProject.make({ projectId })),
		FailedCreateProject: ($) =>
			$.evolve({ action: settledAction('toast', false, ADD_FAILURE) }).emit(
				AddProjectPageEvents.RequestedToast({ text: ADD_FAILURE }),
			),
	},
	subscriptions: () => [
		Subscription.make(
			'hosts',
			hostViewsStream().pipe(Stream.map((read) => AddProjectPageMessage.ChangedHosts({ read }))),
		),
	],
	view: (h, model) => {
		const { remote, name, branch, path, copy, setup, shared, action } = model
		const { hosts } = model.hosts
		const { derivedName, host, remoteError, ready } = readForm(model)
		const text =
			(onInput: (value: string) => typeof AddProjectPageMessage.Type) =>
			({ value }: { readonly value: string }) =>
				onInput(value)
		return h.form
			.class('addproj')
			.on('submit', () => AddProjectPageMessage.SubmittedForm())
			.on(
				'keydown',
				({ key, meta, ctrl }) =>
					key === 'Enter' && (meta || ctrl) ? AddProjectPageMessage.PressedSubmitShortcut() : undefined,
				{ preventDefault: true },
			)
			.children(
				h.p
					.class('settings-lede')
					.children(
						'Each task in a project gets its own worktree and branch, so the agent never edits your checkout.',
					),
				SettingsGroup(h, {
					children: [
						Field(h, {
							label: 'Repository',
							hint: remoteError ?? 'The Git remote the agent pushes to',
							error: Boolean(remoteError),
							children: [
								h.input
									.attrs({ spellcheck: 'false', placeholder: 'git@github.com:acme/app.git' })
									.value(remote)
									.onMount(FocusRepositoryInput())
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedRemote({ value })),
									),
							],
						}).key('repository'),
						Field(h, {
							label: 'Name',
							children: [
								h.input
									.attrs({ placeholder: derivedName || 'app' })
									.value(name)
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedName({ value })),
									),
							],
						}).key('name'),
						Field(h, {
							label: 'Base branch',
							hint: 'New task branches start from here',
							children: [
								h.input
									.attrs({ spellcheck: 'false' })
									.value(branch)
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedBranch({ value })),
									),
							],
						}).key('base-branch'),
					],
				}).key('repository-group'),
				SettingsGroup(h, {
					title: 'Existing checkout',
					children: [
						Field(h, {
							label: 'Host',
							children: [
								h.select
									.class('select')
									.value(host?.host.host_id ?? '')
									.disabled(hosts.length === 0)
									.on('change', ({ value }) => AddProjectPageMessage.PickedHost({ hostId: value }))
									.children(
										hosts.length === 0
											? h.option.key('none').attrs({ value: '' }).children('No hosts yet')
											: null,
										hosts.map((entry) =>
											h.option
												.key(entry.host.host_id)
												.attrs({ value: entry.host.host_id })
												.children(entry.name, entry.online ? '' : ' (offline)'),
										),
									),
							],
						}).key('host'),
						Field(h, {
							label: 'Path',
							hint: 'Optional. Leave blank and the host clones the repository when a task starts.',
							children: [
								h.input
									.attrs({ spellcheck: 'false', placeholder: '~/code/app' })
									.value(path)
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedPath({ value })),
									),
							],
						}).key('path'),
					],
				}).key('checkout-group'),
				SettingsGroup(h, {
					title: 'Each new worktree',
					children: [
						Field(h, {
							label: 'Copy files',
							hint: 'Comma-separated, for example .env, .env.local',
							children: [
								h.input
									.attrs({ spellcheck: 'false', placeholder: '.env' })
									.value(copy)
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedCopy({ value })),
									),
							],
						}).key('copy-files'),
						Field(h, {
							label: 'Setup command',
							hint: 'Runs before the agent starts',
							children: [
								h.input
									.attrs({ spellcheck: 'false', placeholder: 'bun install' })
									.value(setup)
									.on(
										'input',
										text((value) => AddProjectPageMessage.UpdatedSetup({ value })),
									),
							],
						}).key('setup-command'),
					],
				}).key('worktree-group'),
				h.div.class('addproj-foot').children(
					h.label.class('check-row').children(
						h.input
							.attrs({ type: 'checkbox' })
							.checked(shared)
							.on('change', ({ checked }) => AddProjectPageMessage.ToggledShared({ checked })),
						'Visible to your organization',
					),
					h.span.class('sp'),
					h.button
						.attrs({ type: 'button' })
						.class('btn ghost')
						.on('click', AddProjectPageMessage.ClickedCancel())
						.children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(!ready || action.pending)
						.children('Add project ', h.span.class('kbd inv').children('⌘⏎')),
				),
			)
	},
})
