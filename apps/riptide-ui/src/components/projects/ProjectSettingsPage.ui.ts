import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { HoverCard, HoverCardButtonTrigger, HoverCardContent } from '@humanlayer/ui/components/hover-card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { Archive, ChevronRight, CircleHelp, FolderCog, Pencil, Plus, Trash2 } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { UseEffectiveHostResult } from '@/hooks/use-effective-host'
import { effectiveHostStream } from '@/hooks/use-effective-host.ui'
import { getHostId as getDesktopHostId } from '@/integrations/desktop/host'
import { cn } from '@/lib/utils'
import { invalidateProjectsV2, projectsV2ListQuery } from '@/queries/projects-v2'

import { RepositorySourceSetupDialogWired } from '../RepositorySourceSetupDialog.ui'
import { AddRepositoriesDialog } from './AddRepositoriesDialog.ui'
import { ProjectArchiveConfirmDialog } from './ProjectArchiveConfirmDialog.ui'
import { ProjectEditDialog } from './ProjectEditDialog.ui'
import { RepositorySetupDialog } from './RepositorySetupDialog.ui'

type ProjectList = RiptideApiOutputs['projects']['v2']['list']
type Project = ProjectList['projects'][number]
type ProjectRepositories = Project['repositories']

// `invalidateProjectsV2(useQueryClient())`: what the page and every dialog awaited after a change.
export const refreshProjects = () => invalidateProjectsV2(readQueryClient())

const userIdNow = () => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const userIdStream = () =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.user?.id ?? null),
		Stream.changes,
	)

const GoToNewProject = Command.make('app/projects/GoToNewProject', { args: {} }, () =>
	navigate({ to: '/settings/projects/new', replace: true }).pipe(Effect.as(Component.noop)),
)

export const NotifyNoExecutionHost = Command.make('app/projects/NotifyNoExecutionHost', { args: {} }, () =>
	Effect.sync(() => {
		toast.error('No execution host is online')
	}).pipe(Effect.as(Component.noop)),
)

// The glossary in the help card.
const ProjectGlossary = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('space-y-2 text-xs text-muted-foreground')
		.children(
			h.p.children(
				h.strong.class('font-medium text-foreground').children('Project'),
				' = a set of repositories used as a template for a workspace',
			),
			h.p.children(
				h.strong.class('font-medium text-foreground').children('Workspace'),
				' = worktree(s) created from a project that you run tasks in',
			),
			h.p.children(
				h.strong.class('font-medium text-foreground').children('Task'),
				' = a bundle of coding agent sessions that share collaborative artifacts, context, and diffs; often maps 1-1 with a Linear task, Jira ticket, GitHub issue, or other discrete change you want to make across one or more repositories',
			),
		)

// Project row

export const ProjectRowProps = Schema.Struct({
	project: opaque<Project>(),
	expanded: Schema.Boolean,
	// `useAuth().user?.id`.
	userId: Schema.NullOr(Schema.String),
	// `useEffectiveHost()`: null until it has reported.
	host: Schema.NullOr(opaque<UseEffectiveHostResult>()),
})
type RowProps = typeof ProjectRowProps.Type

export const ProjectRowEvents = UiSchema.TaggedEnum({
	// `onToggle()`.
	RequestedToggle: {},
	// `onArchive()`.
	RequestedArchive: {},
})

export const ProjectRowMessage = UiSchema.TaggedEnum({
	ClickedToggle: {},
	ClickedOpenSources: {},
	ClickedEdit: {},
	ClickedArchive: {},
	ClickedEditSetup: { identity: Schema.String },
	ClickedRemoveRepository: { identity: Schema.String },
	ClickedAddRepositories: {},
	ClosedSetupDialog: {},
	ClosedEditDialog: {},
	ClosedAddDialog: {},
	CancelledSourceDialog: {},
	SavedSourceDialog: {},
	SucceededUpdateRepositories: { identities: Schema.Array(Schema.String) },
	FailedUpdateRepositories: {},
	SucceededRefreshAfterSourceSave: {},
})
const RowMsg = ProjectRowMessage

const canEditOf = (props: RowProps) => props.userId === props.project.resourceOwnerUserId

// `updateMutation.mutateAsync({ projectId, repositories })`.
export const UpdateProjectRepositories = Command.make(
	'app/projects/UpdateProjectRepositories',
	{ args: { projectId: Schema.String, repositories: opaque<ProjectRepositories>() } },
	({ projectId, repositories }) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.projects.v2.update.mutationOptions(), { projectId, repositories }),
		).pipe(
			Effect.match({
				onSuccess: () =>
					RowMsg.SucceededUpdateRepositories({
						identities: repositories.map((repo) => repo.repositoryIdentity),
					}),
				onFailure: () => {
					toast.error('Failed to remove repository')
					return RowMsg.FailedUpdateRepositories()
				},
			}),
		),
)

// Drops the path mappings of removed repositories; the recipe is authoritative, so a failure here is ignored.
const dropStaleLocationPaths = (projectId: string, identities: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const hostId = yield* Effect.tryPromise(() => getDesktopHostId())
		if (!hostId) {
			return
		}
		const { location } = yield* Effect.tryPromise(() =>
			readQueryClient().fetchQuery(
				readApi().queryClient.projects.v2.get.queryOptions({ input: { projectId, hostId } }),
			),
		)
		if (!location) {
			return
		}
		const kept = new Set(identities)
		yield* mutate(readApi().queryClient.projects.v2.locations.upsert.mutationOptions(), {
			projectId,
			hostId,
			repositoryPaths: Object.fromEntries(
				Object.entries(location.repositoryPaths).filter(([identity]) => kept.has(identity)),
			),
		})
	}).pipe(Effect.ignore)

// The rest of `removeRepository` once the recipe was updated.
export const FinishRemoveRepository = Command.make(
	'app/projects/FinishRemoveRepository',
	{ args: { projectId: Schema.String, identities: Schema.Array(Schema.String) } },
	({ projectId, identities }) =>
		dropStaleLocationPaths(projectId, identities).pipe(
			Effect.andThen(Effect.tryPromise(() => refreshProjects())),
			Effect.match({
				onSuccess: () => toast.success('Repository removed'),
				onFailure: () => toast.error('Failed to remove repository'),
			}),
			Effect.as(Component.noop),
		),
)

// `onSaved` of the sources dialog: refresh the list, then close it. A failure keeps the dialog, with the dialog's own toast.
const RefreshAfterSourceSave = Command.make('app/projects/RefreshAfterSourceSave', { args: {} }, () =>
	Effect.tryPromise(() => refreshProjects()).pipe(
		Effect.match({
			onSuccess: () => RowMsg.SucceededRefreshAfterSourceSave(),
			onFailure: (error) => {
				toast.error('Failed to save repository sources', {
					description: error.cause instanceof Error ? error.cause.message : undefined,
				})
				return Component.noop
			},
		}),
	),
)

const ProjectRowDef = Html.component({
	name: 'ProjectRow',
	props: ProjectRowProps,
	model: Schema.Struct({
		editOpen: Schema.Boolean,
		addOpen: Schema.Boolean,
		sourceHostId: Schema.NullOr(Schema.String),
		setupIdentity: Schema.NullOr(Schema.String),
		// `updateMutation.isPending`.
		updating: Schema.Boolean,
	}),
	message: ProjectRowMessage,
	events: ProjectRowEvents,
	restore: false,
})

export const ProjectRow = ProjectRowDef.make({
	init: () => ({ editOpen: false, addOpen: false, sourceHostId: null, setupIdentity: null, updating: false }),
	update: {
		ClickedToggle: ($) => $.emit(ProjectRowEvents.RequestedToggle()),
		ClickedOpenSources: ($) => {
			const hostId = $.props.host?.hostId
			return hostId ? $.evolve({ sourceHostId: hostId }) : $.run(NotifyNoExecutionHost.make({}))
		},
		ClickedEdit: ($) => $.evolve({ editOpen: true }),
		ClickedArchive: ($) => $.emit(ProjectRowEvents.RequestedArchive()),
		ClickedEditSetup: ($, { identity }) => $.evolve({ setupIdentity: identity }),
		ClickedRemoveRepository: ($, { identity }) => {
			const { project } = $.props
			if (!canEditOf($.props) || $.model.updating) {
				return $.model
			}
			const remaining = project.repositories.filter((repo) => repo.repositoryIdentity !== identity)
			if (remaining.length === 0) {
				return $.model
			}
			const repositories = remaining.some((repo) => repo.default)
				? remaining
				: remaining.map((repo, index) => (index === 0 ? { ...repo, default: true } : repo))
			return $.evolve({ updating: true }).run(
				UpdateProjectRepositories.make({ projectId: project.id, repositories }),
			)
		},
		ClickedAddRepositories: ($) => $.evolve({ addOpen: true }),
		ClosedSetupDialog: ($) => $.evolve({ setupIdentity: null }),
		ClosedEditDialog: ($) => $.evolve({ editOpen: false }),
		ClosedAddDialog: ($) => $.evolve({ addOpen: false }),
		CancelledSourceDialog: ($) => $.evolve({ sourceHostId: null }),
		SavedSourceDialog: ($) => $.run(RefreshAfterSourceSave.make({})),
		SucceededUpdateRepositories: ($, { identities }) =>
			$.evolve({ updating: false }).run(
				FinishRemoveRepository.make({ projectId: $.props.project.id, identities }),
			),
		FailedUpdateRepositories: ($) => $.evolve({ updating: false }),
		SucceededRefreshAfterSourceSave: ($) => $.evolve({ sourceHostId: null }),
	},
	view: (h, model) => {
		const { project, expanded, host } = h.props
		const props: RowProps = h.props
		const canEdit = canEditOf(props)
		const { sourceHostId, setupIdentity, updating } = model
		const sourceHostName =
			host?.availableHosts.find((available) => available.host_id === sourceHostId)?.host_name ??
			sourceHostId?.slice(0, 8) ??
			''

		const repositoryRow = (repo: ProjectRepositories[number], index: number) =>
			h.div
				.key(repo.repositoryIdentity)
				.class(
					cn(
						'flex flex-wrap items-center justify-between gap-3 py-2',
						index > 0 && 'border-t border-border/50',
					),
				)
				.children(
					h.div
						.class('min-w-0')
						.children(
							h.div
								.class('flex items-center gap-2')
								.children(
									h.span
										.class('truncate text-sm font-medium')
										.children(repo.repositoryIdentity.split('/').pop()),
									repo.default &&
										Badge(h, { variant: 'outline', class: 'shrink-0 text-[10px]' }).children(
											'default',
										),
								),
							h.div.class('truncate text-xs text-muted-foreground').children(repo.repositoryIdentity),
						),
					h.div.class('flex shrink-0 items-center gap-3').children(
						h.span
							.class('text-xs text-muted-foreground')
							.children(
								repo.copyGlobs.length
									? `${repo.copyGlobs.length} ${repo.copyGlobs.length === 1 ? 'glob' : 'globs'}`
									: 'No files',
							),
						h.span
							.class('text-xs text-muted-foreground')
							.children(repo.setupCommand?.trim() ? 'Setup configured' : 'No setup command'),
						h.span.class('text-xs text-muted-foreground').children(repo.defaultBranch),
						Button(h, { size: 'xs', variant: 'outline' })
							.attrs({
								'aria-haspopup': 'dialog',
								'aria-label': `Edit setup for ${repo.repositoryIdentity}`,
							})
							.disabled(!canEdit || updating)
							.on('click', RowMsg.ClickedEditSetup({ identity: repo.repositoryIdentity }))
							.children('Edit'),
						Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'size-7 text-muted-foreground hover:border-destructive hover:bg-destructive/10 hover:text-destructive',
						})
							.attr('aria-label', `Remove ${repo.repositoryIdentity}`)
							.disabled(!canEdit || project.repositories.length === 1 || updating)
							.on('click', RowMsg.ClickedRemoveRepository({ identity: repo.repositoryIdentity }))
							.children(Icon(h, 'Trash2', Trash2, { class: 'size-3.5' })),
					),
				)

		return h.div.class('bg-muted/50').children(
			h.div.class('flex items-center gap-1 pr-2').children(
				h.button
					.attrs({ type: 'button', 'aria-expanded': String(expanded) })
					.class('flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left')
					.on('click', RowMsg.ClickedToggle())
					.children(
						Icon(h, 'ChevronRight', ChevronRight, {
							class: cn(
								'size-3.5 shrink-0 text-muted-foreground transition-transform',
								expanded && 'rotate-90',
							),
						}),
						h.span.class('truncate text-sm font-medium').children(project.name),
						project.private &&
							Badge(h, { variant: 'outline', class: 'shrink-0 text-[10px]' }).children('private'),
						h.span
							.class('shrink-0 text-xs text-muted-foreground')
							.children(
								String(project.repositories.length),
								' ',
								project.repositories.length === 1 ? 'repository' : 'repositories',
							),
					),
				Button(h, {
					variant: 'ghost',
					size: 'icon',
					class: 'size-7 shrink-0 text-muted-foreground hover:text-accent',
				})
					.attr('aria-label', `Edit repository sources for ${project.name}`)
					.on('click', RowMsg.ClickedOpenSources())
					.children(Icon(h, 'FolderCog', FolderCog, { class: 'size-3.5' })),
				Button(h, {
					variant: 'ghost',
					size: 'icon',
					class: 'size-7 shrink-0 text-muted-foreground hover:text-accent',
				})
					.attr('aria-label', `Edit ${project.name}`)
					.disabled(!canEdit)
					.on('click', RowMsg.ClickedEdit())
					.children(Icon(h, 'Pencil', Pencil, { class: 'size-3.5' })),
				Button(h, {
					variant: 'ghost',
					size: 'icon',
					class: 'size-7 shrink-0 text-muted-foreground hover:border-destructive hover:bg-destructive/10 hover:text-destructive',
				})
					.attr('aria-label', `Archive ${project.name}`)
					.disabled(!canEdit)
					.on('click', RowMsg.ClickedArchive())
					.children(Icon(h, 'Archive', Archive, { class: 'size-3.5' })),
			),
			expanded &&
				h.div.class('px-3 pb-2.5 pl-9').children(
					project.repositories.map(repositoryRow),
					h.div.class('border-t border-border/50 pt-2').children(
						Button(h, { size: 'xs', variant: 'outline' })
							.disabled(!canEdit || updating)
							.on('click', RowMsg.ClickedAddRepositories())
							.children(Icon(h, 'Plus', Plus, { class: 'size-3' }), 'Add repositories'),
					),
				),
			setupIdentity !== null &&
				RepositorySetupDialog(h, {
					key: setupIdentity,
					props: { project, identity: setupIdentity, onSaved: refreshProjects },
					onEmit: { RequestedClose: () => RowMsg.ClosedSetupDialog() },
				}),
			model.editOpen &&
				ProjectEditDialog(h, {
					props: { project, onSaved: refreshProjects },
					onEmit: { Closed: () => RowMsg.ClosedEditDialog() },
				}),
			sourceHostId !== null &&
				RepositorySourceSetupDialogWired(h, {
					key: `${project.id}:${sourceHostId}`,
					props: { project, hostId: sourceHostId, hostName: sourceHostName, mode: 'settings' },
					onEmit: {
						Cancelled: () => RowMsg.CancelledSourceDialog(),
						Saved: () => RowMsg.SavedSourceDialog(),
					},
				}),
			model.addOpen &&
				AddRepositoriesDialog(h, {
					props: { project, onChanged: refreshProjects },
					onEmit: { Closed: () => RowMsg.ClosedAddDialog() },
				}),
		)
	},
})

// Settings page

export const ProjectSettingsPageMessage = UiSchema.TaggedEnum({
	ChangedEnabled: { enabled: Schema.Boolean },
	ChangedProjects: { result: opaque<QueryObserverResult<ProjectList>>() },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedHost: { host: opaque<UseEffectiveHostResult>() },
	UpdatedProjectFilter: { value: Schema.String },
	ClickedNewProject: {},
	RequestedToggleProjectRow: { projectId: Schema.String },
	RequestedArchiveProjectRow: { project: opaque<Project>() },
	RequestedCancelArchive: {},
	ConfirmedArchive: {},
	SucceededArchiveProject: {},
	FailedArchiveProject: {},
	SucceededRefreshAfterArchive: {},
})
const PageMsg = ProjectSettingsPageMessage

// `archiveMutation.mutateAsync({ projectId, archived: true })`.
export const ArchiveProject = Command.make(
	'app/projects/ArchiveProject',
	{ args: { projectId: Schema.String } },
	({ projectId }) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.projects.v2.archive.mutationOptions(), { projectId, archived: true }),
		).pipe(
			Effect.match({
				onSuccess: () => PageMsg.SucceededArchiveProject(),
				onFailure: () => {
					toast.error('Failed to archive project')
					return PageMsg.FailedArchiveProject()
				},
			}),
		),
)

// The list refresh that follows a successful archive: the dialog closes once the list is current.
export const RefreshAfterArchive = Command.make('app/projects/RefreshAfterArchive', { args: {} }, () =>
	Effect.tryPromise(() => refreshProjects()).pipe(
		Effect.match({
			onSuccess: () => {
				toast.success('Project archived')
				return PageMsg.SucceededRefreshAfterArchive()
			},
			onFailure: () => {
				toast.error('Failed to archive project')
				return Component.noop
			},
		}),
	),
)

const filterProjects = (projects: ReadonlyArray<Project>, filter: string) => {
	const normalizedFilter = filter.toLowerCase().trim()
	return normalizedFilter
		? projects.filter(
				(project) =>
					project.name.toLowerCase().includes(normalizedFilter) ||
					(project.description ?? '').toLowerCase().includes(normalizedFilter) ||
					project.repositories.some((repo) =>
						repo.repositoryIdentity.toLowerCase().includes(normalizedFilter),
					),
			)
		: projects
}

const PageDef = Html.component({
	name: 'ProjectSettingsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		// `useSettingsStore((state) => state.projectsV2Enabled)`.
		enabled: Schema.Boolean,
		// `useQuery(list)`: null until the observer has reported.
		projects: Schema.NullOr(opaque<QueryObserverResult<ProjectList>>()),
		// Rows are expanded by default, so the collapsed ones are tracked.
		collapsedProjectIds: Schema.Array(Schema.String),
		projectFilter: Schema.String,
		archiveTarget: Schema.NullOr(opaque<Project>()),
		// `archiveMutation.isPending`.
		archiving: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		host: Schema.NullOr(opaque<UseEffectiveHostResult>()),
	}),
	message: ProjectSettingsPageMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
})

export const ProjectSettingsPage = PageDef.make({
	init: () => ({
		enabled: useSettingsStore.getState().projectsV2Enabled,
		projects: null,
		collapsedProjectIds: [],
		projectFilter: '',
		archiveTarget: null,
		archiving: false,
		userId: userIdNow(),
		host: null,
	}),
	update: {
		ChangedEnabled: ($, { enabled }) => $.evolve({ enabled }),
		ChangedProjects: ($, { result }) => $.evolve({ projects: result }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedHost: ($, { host }) => $.evolve({ host }),
		UpdatedProjectFilter: ($, { value }) => $.evolve({ projectFilter: value }),
		ClickedNewProject: ($) => $.run(GoToNewProject.make({})),
		RequestedToggleProjectRow: ($, { projectId }) =>
			$.evolve({
				collapsedProjectIds: (collapsed) =>
					collapsed.includes(projectId)
						? collapsed.filter((id) => id !== projectId)
						: [...collapsed, projectId],
			}),
		RequestedArchiveProjectRow: ($, { project }) => $.evolve({ archiveTarget: project }),
		RequestedCancelArchive: ($) => $.evolve({ archiveTarget: null }),
		ConfirmedArchive: ($) =>
			$.model.archiveTarget === null
				? $.model
				: $.evolve({ archiving: true }).run(ArchiveProject.make({ projectId: $.model.archiveTarget.id })),
		SucceededArchiveProject: ($) => $.evolve({ archiving: false }).run(RefreshAfterArchive.make({})),
		FailedArchiveProject: ($) => $.evolve({ archiving: false }),
		SucceededRefreshAfterArchive: ($) => $.evolve({ archiveTarget: null }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'enabled',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((enabled) => PageMsg.ChangedEnabled({ enabled })),
			),
		),
		Subscription.make('user', userIdStream().pipe(Stream.map((userId) => PageMsg.ChangedUserId({ userId })))),
		model.enabled &&
			Subscription.make(
				'projects',
				apiQueryStream((api) => projectsV2ListQuery(api.queryClient)).pipe(
					Stream.map((result) => PageMsg.ChangedProjects({ result })),
				),
			),
		model.enabled &&
			Subscription.make('host', effectiveHostStream().pipe(Stream.map((host) => PageMsg.ChangedHost({ host })))),
	],
	view: (h, model) => {
		const { projects: result, projectFilter, archiveTarget, userId, host } = model
		if (!model.enabled) {
			return h.p
				.class('text-sm text-muted-foreground')
				.children('Enable Projects V2 in Experiments to manage project recipes.')
		}
		const projects = result?.data?.projects ?? []
		const loading = result === null || result.isLoading
		const filteredProjects = filterProjects(projects, projectFilter)

		return h.div.class('space-y-6').children(
			// The dialog is first, so it never takes the `:last-child` slot of the page's own content.
			archiveTarget !== null &&
				ProjectArchiveConfirmDialog(h, {
					props: { projectName: archiveTarget.name, pending: model.archiving },
					onEmit: {
						Confirmed: () => PageMsg.ConfirmedArchive(),
						Cancelled: () => PageMsg.RequestedCancelArchive(),
					},
				}),
			HoverCard(h, {
				props: { openDelay: 150, sideOffset: 4 },
				onEmit: { ChangedOpen: () => undefined },
				view: (hoverCard) =>
					h.p.class('text-sm leading-relaxed text-muted-foreground').children(
						h.strong.class('font-medium text-foreground').children('Projects'),
						' are reusable selections or groups of repositories. A Project serves as a template for a ',
						h.strong.class('font-medium text-foreground').children('Workspace'),
						', which is the bundle of Git worktrees that are created when you start work on a task.',
						HoverCardContent(h, hoverCard, {
							class: 'w-96',
							children: [ProjectGlossary(h)],
						}),
						HoverCardButtonTrigger(
							hoverCard,
							Button(h, {
								variant: 'ghost',
								size: 'icon',
								class: 'ml-1 size-6 align-middle text-muted-foreground',
							}).attr('aria-label', 'What are projects, workspaces, and tasks?'),
						).children(Icon(h, 'CircleQuestionMark', CircleHelp, { class: 'size-3.5' })),
					),
			}),
			h.div.class('flex items-center gap-2').children(
				h.h3.class('text-sm font-semibold').children('Your projects'),
				Input(h, { class: 'ml-auto w-56' })
					.attrs({ 'aria-label': 'Filter projects', placeholder: 'Filter projects…' })
					.value(projectFilter)
					.on('input', ({ value }) => PageMsg.UpdatedProjectFilter({ value })),
				Button(h, { size: 'sm' })
					.on('click', PageMsg.ClickedNewProject())
					.children(Icon(h, 'Plus', Plus, { class: 'size-3.5' }), 'New project'),
			),
			loading && h.p.class('text-sm text-muted-foreground').children('Loading…'),
			!loading &&
				projects.length === 0 &&
				h.p.class('text-sm text-muted-foreground').children('No projects yet. Create one to get started.'),
			projects.length > 0 &&
				filteredProjects.length === 0 &&
				h.p.class('text-sm text-muted-foreground').children('No projects match your filter.'),
			filteredProjects.length > 0 &&
				h.div.class('space-y-4').children(
					filteredProjects.map((project) =>
						ProjectRow(h, {
							key: project.id,
							props: {
								project,
								expanded: !model.collapsedProjectIds.includes(project.id),
								userId,
								host,
							},
							onEmit: {
								RequestedToggle: () => PageMsg.RequestedToggleProjectRow({ projectId: project.id }),
								RequestedArchive: () => PageMsg.RequestedArchiveProjectRow({ project }),
							},
						}),
					),
				),
		)
	},
})
