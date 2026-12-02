import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { DiscoveredGitRepository } from '@humanlayer/riptide-electron-rpc'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, queryStream, readApi } from '@/effect-ui/query.ui'
import { getHostId as getDesktopHostId } from '@/integrations/desktop/host'
import { discoverGitRepositories } from '@/integrations/desktop/repository-discovery'

import {
	ProjectRepositoryPicker,
	ProjectRepositoryPickerContent,
	ProjectRepositoryPickerTrigger,
	type ProjectRepositorySelection,
} from './ProjectRepositoryPicker.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]
type ProjectDetail = RiptideApiOutputs['projects']['v2']['get']
type Paths = Record<string, string>

export function repositoryPathLabel(
	identity: string,
	paths: Record<string, string>,
	initialPaths: Record<string, string>,
) {
	if (paths[identity]) return `Selected: ${paths[identity]}`
	if (initialPaths[identity]) return `Remembered: ${initialPaths[identity]}`
	return 'No folder selected'
}

export const ProjectLocationEditorProps = Schema.Struct({
	project: opaque<Project>(),
	// Awaited after the paths are saved, to refresh the project list.
	onSaved: opaque<() => Promise<void>>(),
})

// `onClose()`: the dialog was dismissed or the paths were saved.
export const ProjectLocationEditorEvents = UiSchema.TaggedEnum({ Closed: {} })

export const ProjectLocationEditorMessage = UiSchema.TaggedEnum({
	ChangedHost: { result: opaque<QueryObserverResult<string | null>>() },
	ChangedProject: { result: opaque<QueryObserverResult<ProjectDetail>>() },
	ChangedFormKey: {},
	SelectedRepository: { repository: opaque<ProjectRepositorySelection>() },
	ClickedSave: {},
	ClickedCancel: {},
	RequestedCloseDialog: {},
	SucceededSavePaths: {},
	FailedSavePaths: {},
	SucceededRefresh: {},
	FailedRefresh: {},
})
const Msg = ProjectLocationEditorMessage

const SavePaths = Command.make(
	'app/projects/SaveLocationPaths',
	{
		args: {
			projectId: Schema.String,
			hostId: Schema.NullOr(Schema.String),
			repositoryPaths: Schema.Record(Schema.String, Schema.String),
		},
	},
	({ projectId, hostId, repositoryPaths }) =>
		(hostId
			? mutate(readApi().queryClient.projects.v2.locations.upsert.mutationOptions(), {
					projectId,
					hostId,
					repositoryPaths,
				})
			: Effect.fail(new Error('Local desktop host unavailable'))
		).pipe(
			Effect.match({
				onSuccess: () => Msg.SucceededSavePaths(),
				onFailure: () => Msg.FailedSavePaths(),
			}),
		),
)

const RefreshProjects = Command.make(
	'app/projects/RefreshAfterSavingLocationPaths',
	{ args: { onSaved: opaque<() => Promise<void>>() } },
	({ onSaved }) =>
		Effect.tryPromise(() => onSaved()).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => {
						toast.success('Local paths updated')
						return Msg.SucceededRefresh()
					}),
				onFailure: () =>
					Effect.sync(() => {
						toast.error('Failed to update local paths')
						return Msg.FailedRefresh()
					}),
			}),
		),
)

const NotifySaveFailed = Command.make('app/projects/NotifyLocationPathsFailed', {}, () =>
	Effect.sync(() => {
		toast.error('Failed to update local paths')
	}).pipe(Effect.as(Component.noop)),
)

const identitiesOf = (project: Pick<Project, 'repositories'>) =>
	new Set(project.repositories.map((repository) => repository.repositoryIdentity))

// The dialog body once the paths are loaded: the picker, one row per repository, and the footer. They are the children of the dialog's content, so they are returned as a list.
// `onSelect`, `onCancel` and `onSave` are the messages of the caller; `paths` and `pending` are what its Model holds.
export const ProjectLocationEditorForm = <M>(
	h: Html.H<M>,
	input: {
		readonly project: Pick<Project, 'repositories'>
		readonly initialPaths: Paths
		readonly paths: Paths
		readonly pending: boolean
		readonly discoverRepositories?: (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>>
		readonly onSelect: (selection: ProjectRepositorySelection) => M
		readonly onCancel: M
		readonly onSave: M
	},
) => {
	const { project, initialPaths, paths, pending, discoverRepositories = discoverGitRepositories } = input
	const identities = identitiesOf(project)
	return [
		ProjectRepositoryPicker(h, {
			props: {
				githubRepositories: [],
				githubRepositoriesLoading: false,
				discoverRepositories,
				stagedIdentities: new Set<string>(),
				locationRepositoryIdentities: identities,
				disabled: pending,
			},
			onEmit: { Selected: ({ repository }) => input.onSelect(repository) },
			view: (picker) =>
				h.div.class('min-h-0 space-y-4 overflow-y-auto').children(
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							'Already have these repositories on this computer? Select their folders. Otherwise, we’ll clone them for you.',
						),
					ProjectRepositoryPickerContent(h, picker),
					ProjectRepositoryPickerTrigger(h, picker),
					project.repositories.map((repository) =>
						h.div
							.key(repository.repositoryIdentity)
							.class('space-y-1.5')
							.children(
								h.p.class('text-xs font-medium').children(repository.repositoryIdentity),
								h.p
									.class('break-all text-xs text-muted-foreground')
									.children(repositoryPathLabel(repository.repositoryIdentity, paths, initialPaths)),
							),
					),
				),
		}),
		DialogFooter(h, { class: 'shrink-0' }).children(
			Button(h, { variant: 'secondary' }).disabled(pending).on('click', input.onCancel).children('Cancel'),
			Button(h)
				.disabled(pending || Object.keys(paths).length === 0)
				.on('click', input.onSave)
				.children(pending ? 'Saving...' : 'Save paths'),
		),
	]
}

const ProjectLocationEditorDef = Html.component({
	name: 'ProjectLocationEditor',
	props: ProjectLocationEditorProps,
	model: Schema.Struct({
		// `useQuery` results; undefined until the first one arrives, which `isLoading` covers.
		host: opaque<QueryObserverResult<string | null> | undefined>(),
		projectResult: opaque<QueryObserverResult<ProjectDetail> | undefined>(),
		// The form's `paths` state: it starts over when the project or the host changes.
		paths: Schema.Record(Schema.String, Schema.String),
		// `mutation.isPending`.
		pending: Schema.Boolean,
	}),
	message: ProjectLocationEditorMessage,
	events: ProjectLocationEditorEvents,
	restore: false,
})

const save = ProjectLocationEditorDef.update(($) => {
	const { paths, pending, host } = $.model
	if (pending || Object.keys(paths).length === 0) {
		return $.model
	}
	const identities = identitiesOf($.props.project)
	const repositoryPaths = Object.fromEntries(
		Object.entries(paths).filter(([identity, path]) => identities.has(identity) && path.length > 0),
	)
	return $.evolve({ pending: true }).run(
		SavePaths.make({ projectId: $.props.project.id, hostId: host?.data ?? null, repositoryPaths }),
	)
})

const cancel = ProjectLocationEditorDef.update(($) => $.emit(ProjectLocationEditorEvents.Closed()))

// `ProjectLocationEditor(h, { props: { project, onSaved }, onEmit: { Closed } })`: the dialog is always open; `Closed` ends it.
export const ProjectLocationEditor = ProjectLocationEditorDef.make({
	init: () => ({ host: undefined, projectResult: undefined, paths: {}, pending: false }),
	update: {
		ChangedHost: ($, { result }) => $.evolve({ host: result }),
		ChangedProject: ($, { result }) => $.evolve({ projectResult: result }),
		ChangedFormKey: ($) => $.evolve({ paths: {} }),
		SelectedRepository: ($, { repository }) => {
			const identity = normalizeRepositoryIdentity(repository.remoteUrl)
			const path = repository.path
			if (identity && identitiesOf($.props.project).has(identity) && path !== null) {
				return $.evolve({ paths: (current) => ({ ...current, [identity]: path }) })
			}
			return $.model
		},
		ClickedSave: save,
		ClickedCancel: cancel,
		// `onOpenChange(false)`: nothing closes the dialog while the paths are being saved.
		RequestedCloseDialog: ($) => ($.model.pending ? $.model : $.emit(ProjectLocationEditorEvents.Closed())),
		SucceededSavePaths: ($) => $.evolve({ pending: false }).run(RefreshProjects.make({ onSaved: $.props.onSaved })),
		FailedSavePaths: ($) => $.evolve({ pending: false }).run(NotifySaveFailed.make({})),
		SucceededRefresh: ($) => $.emit(ProjectLocationEditorEvents.Closed()),
		FailedRefresh: ($) => $.model,
	},
	subscriptions: ({ props, model }) => {
		const hostId = model.host?.data ?? ''
		return [
			Subscription.make(
				'host',
				queryStream({ queryKey: ['desktop-host-id'], queryFn: getDesktopHostId }).pipe(
					Stream.map((result) => Msg.ChangedHost({ result })),
				),
			),
			hostId !== '' &&
				Subscription.make('project', [props.project.id, hostId], ([projectId, host]) =>
					apiQueryStream((api) => ({
						...api.queryClient.projects.v2.get.queryOptions({ input: { projectId, hostId: host } }),
						enabled: true,
					})).pipe(Stream.map((result) => Msg.ChangedProject({ result }))),
				),
			Subscription.make('form-key', [props.project.id, hostId], () => Stream.make(Msg.ChangedFormKey())),
		]
	},
	view: (h, model) => {
		const { project } = h.props
		const { host, projectResult, paths, pending } = model
		const hostId = host?.data
		const loading =
			host === undefined ||
			host.isLoading ||
			(Boolean(hostId) && (projectResult === undefined || projectResult.isLoading))
		const content = () => {
			if (loading) {
				return [h.p.class('text-sm text-muted-foreground').children('Loading paths...')]
			}
			if (!hostId) {
				return [h.p.class('text-sm text-destructive').children('Local paths require the desktop app.')]
			}
			if (projectResult?.error && !projectResult.data) {
				return [h.p.class('text-sm text-destructive').children('Unable to load local paths.')]
			}
			return ProjectLocationEditorForm(h, {
				project,
				initialPaths: projectResult?.data?.location?.repositoryPaths ?? {},
				paths,
				pending,
				onSelect: (repository) => Msg.SelectedRepository({ repository }),
				onCancel: Msg.ClickedCancel(),
				onSave: Msg.ClickedSave(),
			})
		}

		return Dialog(h, {
			props: { open: true },
			onEmit: {
				RequestedClose: () => Msg.RequestedCloseDialog(),
				RequestedOpen: () => undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'flex max-h-[90dvh] flex-col overflow-hidden',
					children: [
						DialogHeader(h).children(DialogTitle(h, dialog).children('Local repository paths')),
						...content(),
					],
				}) ?? h.text(''),
		})
	},
})
