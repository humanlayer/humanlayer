import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { DiscoveredGitRepository } from '@humanlayer/riptide-electron-rpc'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	type DialogParts,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Option, Schema, Stream } from 'effect'
import { FolderGit2, FolderOpen, LoaderCircle } from 'lucide'
import { toast } from 'sonner'

import { DirectorySearchInputWithFilesystem } from '@/components/DirectorySearchInputWithFilesystem.ui'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { isColocatedHost, localHostIdStream } from '@/hooks/use-colocated.ui'
import { homeDirectoryStream } from '@/hooks/use-home-directory.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { pickExistingDirectory } from '@/integrations/desktop/directory-picker'
import { discoverGitRepositories } from '@/integrations/desktop/repository-discovery'
import { compactRepositorySourcePath, initialRepositorySourceSelections } from '@/lib/repository-sources'
import { isDesktop } from '@/lib/utils'

const SourceSelection = Schema.Union([
	Schema.Struct({ kind: Schema.Literal('unknown') }),
	Schema.Struct({ kind: Schema.Literal('filesystem'), path: Schema.String }),
	Schema.Struct({ kind: Schema.Literal('managed_clone') }),
])
type SourceSelection = typeof SourceSelection.Type

const SourceSelections = Schema.Record(Schema.String, SourceSelection)
type SourceSelections = typeof SourceSelections.Type

const SourceRepository = Schema.Struct({ repositoryIdentity: Schema.String, default: Schema.Boolean })

type DiscoverRepositories = (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>>
type PickDirectory = () => Promise<string | null>

export interface RepositorySourceSetupDialogWiredProps {
	project: { id: string; repositories: ReadonlyArray<{ repositoryIdentity: string; default: boolean }> }
	hostId: string
	hostName?: string | null
	mode: 'launch' | 'settings'
}

export interface TaskRepositorySourceSetupDialogWiredProps {
	taskId: string
	repositories: ReadonlyArray<{ repositoryIdentity: string; default: boolean }>
	hostId: string
	hostName?: string | null
	/** Defaults to "Save & launch"; the session launcher passes "Save" when saving does not launch. */
	submitLabel?: string
}

const without = (errors: Readonly<Record<string, string>>, identity: string) => {
	const next = { ...errors }
	delete next[identity]
	return next
}

const withError = (errors: Readonly<Record<string, string>>, identity: string, error: string | null) => {
	if (error === null) {
		return without(errors, identity)
	}
	return { ...errors, [identity]: error }
}

const validateFilesystemSource = (input: {
	readonly path: string
	readonly identity: string
	readonly isColocated: boolean
	readonly homeDirectory: string | null
	readonly discover: DiscoverRepositories
}): Effect.Effect<{ error: string | null; path: string }> =>
	Effect.gen(function* () {
		const trimmedPath = input.path.trim()
		if (!trimmedPath) {
			return { error: 'Choose or enter a repository folder.', path: trimmedPath }
		}
		if (!input.isColocated) {
			return { error: null, path: trimmedPath }
		}
		const discovered = yield* Effect.tryPromise(() => input.discover(trimmedPath)).pipe(Effect.option)
		if (Option.isNone(discovered)) {
			return { error: 'Could not inspect this folder.', path: input.path }
		}
		const match = discovered.value.find((repository) =>
			repository.remotes.some((remote) => normalizeRepositoryIdentity(remote.url) === input.identity),
		)
		if (!match) {
			return { error: `This folder is not a checkout of ${input.identity}.`, path: input.path }
		}
		return { error: null, path: compactRepositorySourcePath(match.path, input.homeDirectory) }
	})

const ValidationArgs = {
	identity: Schema.String,
	path: Schema.String,
	isColocated: Schema.Boolean,
	homeDirectory: Schema.NullOr(Schema.String),
	discover: opaque<DiscoverRepositories>(),
}

const SubmitResult = Schema.Struct({
	identity: Schema.String,
	// The path as it was before the check: empty for a source that is not a folder.
	path: Schema.String,
	error: Schema.NullOr(Schema.String),
	source: SourceSelection,
})

const FormMessage = UiSchema.TaggedEnum({
	ChangedHomeDirectory: { homeDirectory: Schema.String },
	UpdatedSource: { identity: Schema.String, source: SourceSelection },
	ClickedUseManagedForAll: {},
	ClickedCancel: {},
	ClickedBrowse: { identity: Schema.String },
	BlurredPath: { identity: Schema.String, path: Schema.String },
	SubmittedForm: {},
	CompletedValidateSource: {
		identity: Schema.String,
		path: Schema.String,
		error: Schema.NullOr(Schema.String),
		resolvedPath: Schema.String,
	},
	CompletedSubmitSources: { results: Schema.Array(SubmitResult) },
	CompletedPickDirectory: { identity: Schema.String, path: Schema.NullOr(Schema.String) },
})

const ValidateSource = Command.make(
	'app/repository-source-setup/ValidateSource',
	{ args: ValidationArgs },
	({ identity, path, isColocated, homeDirectory, discover }) =>
		validateFilesystemSource({ identity, path, isColocated, homeDirectory, discover }).pipe(
			Effect.map((result) =>
				FormMessage.CompletedValidateSource({ identity, path, error: result.error, resolvedPath: result.path }),
			),
		),
)

const checkSubmitEntry = (input: {
	readonly identity: string
	readonly source: SourceSelection
	readonly isColocated: boolean
	readonly homeDirectory: string | null
	readonly discover: DiscoverRepositories
}): Effect.Effect<typeof SubmitResult.Type> => {
	const { identity, source } = input
	if (source.kind !== 'filesystem') {
		return Effect.succeed({ identity, path: '', error: null, source })
	}
	return validateFilesystemSource({
		identity,
		path: source.path,
		isColocated: input.isColocated,
		homeDirectory: input.homeDirectory,
		discover: input.discover,
	}).pipe(
		Effect.map((result) => ({
			identity,
			path: source.path,
			error: result.error,
			source: { kind: 'filesystem' as const, path: result.path },
		})),
	)
}

const SubmitSources = Command.make(
	'app/repository-source-setup/SubmitSources',
	{
		args: {
			entries: Schema.Array(Schema.Struct({ identity: Schema.String, source: SourceSelection })),
			isColocated: Schema.Boolean,
			homeDirectory: Schema.NullOr(Schema.String),
			discover: opaque<DiscoverRepositories>(),
		},
	},
	({ entries, isColocated, homeDirectory, discover }) =>
		Effect.forEach(
			entries,
			({ identity, source }) => checkSubmitEntry({ identity, source, isColocated, homeDirectory, discover }),
			{ concurrency: 'unbounded' },
		).pipe(Effect.map((results) => FormMessage.CompletedSubmitSources({ results }))),
)

const BrowseDirectory = Command.make(
	'app/repository-source-setup/BrowseDirectory',
	{
		args: {
			identity: Schema.String,
			homeDirectory: Schema.NullOr(Schema.String),
			pickDirectory: opaque<PickDirectory>(),
		},
	},
	({ identity, homeDirectory, pickDirectory }) =>
		Effect.promise(() => pickDirectory()).pipe(
			Effect.map((selectedPath) =>
				FormMessage.CompletedPickDirectory({
					identity,
					path: selectedPath ? compactRepositorySourcePath(selectedPath, homeDirectory) : null,
				}),
			),
		),
)

export const RepositorySourceSetupFormProps = Schema.Struct({
	repositories: Schema.Array(SourceRepository),
	hostName: Schema.String,
	initialSources: SourceSelections,
	isColocated: Schema.Boolean,
	allowUnknown: Schema.optional(Schema.Boolean),
	pending: Schema.Boolean,
	submitLabel: Schema.String,
	discoverRepositories: Schema.optional(opaque<DiscoverRepositories>()),
	pickDirectory: Schema.optional(opaque<PickDirectory>()),
	homeDirectory: Schema.optional(Schema.NullOr(Schema.String)),
})

export const RepositorySourceSetupFormEvents = UiSchema.TaggedEnum({
	// `onCancel()`.
	Cancelled: {},
	// `onSave(sources)`: every folder was checked and none is unknown unless `allowUnknown`.
	RequestedSave: { sources: SourceSelections },
})

const RepositorySourceSetupFormModel = Schema.Struct({
	sources: SourceSelections,
	errors: Schema.Record(Schema.String, Schema.String),
	// `useHomeDirectory()`: null until the desktop shell answers.
	detectedHomeDirectory: Schema.NullOr(Schema.String),
})

type FormContext = Component.Update<
	typeof RepositorySourceSetupFormModel.Type,
	typeof FormMessage.Type,
	typeof RepositorySourceSetupFormEvents.Type,
	typeof RepositorySourceSetupFormProps.Type
>

const homeDirectoryOf = ($: FormContext) =>
	$.props.homeDirectory === undefined ? $.model.detectedHomeDirectory : $.props.homeDirectory

const validateSourceCommand = ($: FormContext, identity: string, path: string) =>
	ValidateSource.make({
		identity,
		path,
		isColocated: $.props.isColocated,
		homeDirectory: homeDirectoryOf($),
		discover: $.props.discoverRepositories ?? discoverGitRepositories,
	})

// What `validateOne` did to the state once the folder was checked: a folder found by its checkout replaces the typed path.
const applyValidation = (
	model: typeof RepositorySourceSetupFormModel.Type,
	result: { identity: string; path: string; error: string | null; resolvedPath: string },
) => ({
	sources:
		result.error === null && result.resolvedPath !== result.path
			? { ...model.sources, [result.identity]: { kind: 'filesystem' as const, path: result.resolvedPath } }
			: model.sources,
	errors: withError(model.errors, result.identity, result.error),
})

const SetupFormDef = Html.component({
	name: 'RepositorySourceSetupForm',
	props: RepositorySourceSetupFormProps,
	model: RepositorySourceSetupFormModel,
	message: FormMessage,
	events: RepositorySourceSetupFormEvents,
})

// The form of the dialog: the `<form>` with its rows and footer. The header is `RepositorySourceSetupHeader`, drawn by the
// dialog that owns the title: both sit in the dialog content, as the React form's fragment did.
// Draw it as `RepositorySourceSetupForm(h, { key?, props: { repositories, hostName, initialSources, isColocated, allowUnknown?, pending, submitLabel, discoverRepositories?, pickDirectory?, homeDirectory? }, onEmit: { Cancelled, RequestedSave } })`.
// `initialSources` seeds the state (re-key to start over); `repositories` is `project.repositories`.
export const RepositorySourceSetupForm = SetupFormDef.make({
	init: ($) =>
		$.set({
			sources: initialRepositorySourceSelections($.props.initialSources, $.props.allowUnknown ?? false),
			errors: {},
			detectedHomeDirectory: null,
		}),
	update: {
		ChangedHomeDirectory: ($, { homeDirectory }) => $.evolve({ detectedHomeDirectory: homeDirectory }),
		UpdatedSource: ($, { identity, source }) =>
			$.evolve({
				sources: (current) => ({ ...current, [identity]: source }),
				errors: (current) => without(current, identity),
			}),
		ClickedUseManagedForAll: ($) =>
			$.evolve({
				sources: (current) =>
					Object.fromEntries(
						Object.keys(current).map((identity) => [identity, { kind: 'managed_clone' as const }]),
					),
			}),
		ClickedCancel: ($) => $.emit(RepositorySourceSetupFormEvents.Cancelled()),
		ClickedBrowse: ($, { identity }) =>
			$.run(
				BrowseDirectory.make({
					identity,
					homeDirectory: homeDirectoryOf($),
					pickDirectory: $.props.pickDirectory ?? pickExistingDirectory,
				}),
			),
		BlurredPath: ($, { identity, path }) => $.run(validateSourceCommand($, identity, path)),
		SubmittedForm: ($) => {
			if ($.props.pending) {
				return $.model
			}
			return $.run(
				SubmitSources.make({
					entries: Object.entries($.model.sources).map(([identity, source]) => ({ identity, source })),
					isColocated: $.props.isColocated,
					homeDirectory: homeDirectoryOf($),
					discover: $.props.discoverRepositories ?? discoverGitRepositories,
				}),
			)
		},
		CompletedValidateSource: ($, result) => $.evolve(applyValidation($.model, result)),
		CompletedSubmitSources: ($, { results }) => {
			const checked = results.reduce(
				(model, result) =>
					result.source.kind === 'filesystem'
						? { ...model, ...applyValidation(model, { ...result, resolvedPath: result.source.path }) }
						: model,
				$.model,
			)
			const next = $.set(checked)
			if (results.some((result) => result.error !== null)) {
				return next
			}
			if (!($.props.allowUnknown ?? false) && results.some((result) => result.source.kind === 'unknown')) {
				return next
			}
			return next.emit(
				RepositorySourceSetupFormEvents.RequestedSave({
					sources: Object.fromEntries(results.map((result) => [result.identity, result.source])),
				}),
			)
		},
		CompletedPickDirectory: ($, { identity, path }) =>
			path === null
				? $.model
				: $.evolve({
						sources: (current) => ({ ...current, [identity]: { kind: 'filesystem' as const, path } }),
						errors: (current) => without(current, identity),
					}).run(validateSourceCommand($, identity, path)),
	},
	subscriptions: () => [
		Subscription.make(
			'home-directory',
			homeDirectoryStream().pipe(
				Stream.map((homeDirectory) => FormMessage.ChangedHomeDirectory({ homeDirectory })),
			),
		),
	],
	view: (h, model) => {
		const { repositories, hostName, isColocated, allowUnknown = false, pending, submitLabel } = h.props
		return h.form
			.class('flex min-h-0 flex-1 flex-col')
			.on('submit', FormMessage.SubmittedForm(), { preventDefault: true })
			.children(
				h.div
					.class('mb-2 flex justify-end')
					.children(
						Button(h, { type: 'button', variant: 'ghost', size: 'xs' })
							.disabled(pending)
							.on('click', FormMessage.ClickedUseManagedForAll())
							.children('Use managed for all'),
					),
				h.div.class('min-h-0 divide-y divide-border/60 overflow-y-auto border-y border-border/60').children(
					repositories.map((repository) => {
						const identity = repository.repositoryIdentity
						const source = model.sources[identity] ?? { kind: 'unknown' as const }
						const error = model.errors[identity]
						return h.div
							.key(identity)
							.class('space-y-2 py-3')
							.children(
								h.div.class('flex items-center gap-2').children(
									h.span
										.attrs({ title: identity })
										.class('min-w-0 flex-1 truncate font-mono text-xs')
										.children(identity),
									repository.default &&
										Badge(h, { variant: 'outline', class: 'text-[10px]' }).children('default'),
									h.div
										.attrs({ role: 'radiogroup', 'aria-label': `Source for ${identity}` })
										.class('flex rounded-md border border-border p-0.5')
										.children(
											Button(h, {
												type: 'button',
												size: 'xs',
												variant: source.kind === 'managed_clone' ? 'secondary' : 'ghost',
											})
												.attrs({
													role: 'radio',
													'aria-checked': String(source.kind === 'managed_clone'),
												})
												.on(
													'click',
													FormMessage.UpdatedSource({
														identity,
														source: { kind: 'managed_clone' },
													}),
												)
												.children('Managed'),
											Button(h, {
												type: 'button',
												size: 'xs',
												variant: source.kind === 'filesystem' ? 'secondary' : 'ghost',
											})
												.attrs({
													role: 'radio',
													'aria-checked': String(source.kind === 'filesystem'),
												})
												.on(
													'click',
													FormMessage.UpdatedSource({
														identity,
														source: {
															kind: 'filesystem',
															path: source.kind === 'filesystem' ? source.path : '',
														},
													}),
												)
												.children('On disk'),
										),
								),
								source.kind === 'filesystem' &&
									h.div.class('flex items-start gap-2').children(
										h.div.class('min-w-0 flex-1').children(
											isColocated
												? DirectorySearchInputWithFilesystem(h, {
														key: identity,
														props: {
															ariaLabel: `Path for ${identity}`,
															value: source.path,
															placeholder: '~/code/repository',
															disabled: pending,
															canConfirm: true,
														},
														onEmit: {
															RequestedValue: ({ value }) =>
																FormMessage.UpdatedSource({
																	identity,
																	source: { kind: 'filesystem', path: value },
																}),
															Validated: ({ path }) =>
																FormMessage.BlurredPath({ identity, path }),
															Confirmed: () => FormMessage.SubmittedForm(),
														},
													})
												: Input(h, { class: 'font-mono' })
														.attrs({
															'aria-label': `Path for ${identity}`,
															placeholder: '~/code/repository',
														})
														.value(source.path)
														.disabled(pending)
														.on('input', ({ value }) =>
															FormMessage.UpdatedSource({
																identity,
																source: { kind: 'filesystem', path: value },
															}),
														),
											error !== undefined &&
												error !== '' &&
												h.p
													.attrs({ role: 'alert' })
													.class('mt-1 text-xs text-destructive')
													.children(error),
											!isColocated &&
												h.p
													.class('mt-1 text-[11px] text-muted-foreground')
													.children(`Path on ${hostName}; checked when launch begins.`),
										),
										isColocated &&
											Button(h, { type: 'button', variant: 'outline', size: 'sm' })
												.disabled(pending)
												.on('click', FormMessage.ClickedBrowse({ identity }))
												.children(
													Icon(h, 'FolderOpen', FolderOpen, { class: 'size-3.5' }),
													' Browse',
												),
									),
								allowUnknown &&
									source.kind !== 'unknown' &&
									Button(h, {
										type: 'button',
										variant: 'link',
										size: 'xs',
										class: 'h-auto px-0 text-muted-foreground',
									})
										.on(
											'click',
											FormMessage.UpdatedSource({ identity, source: { kind: 'unknown' } }),
										)
										.children('Forget preference'),
								source.kind === 'unknown' &&
									h.p.class('text-xs text-muted-foreground').children('No source preference saved.'),
							)
					}),
				),
				h.p
					.class('mt-3 text-xs text-muted-foreground')
					.children(
						'Managed repositories are cloned and cached on the selected machine. Git credentials must already work on that machine.',
					),
				DialogFooter(h, { class: 'mt-4 shrink-0' }).children(
					Button(h, { type: 'button', variant: 'secondary' })
						.disabled(pending)
						.on('click', FormMessage.ClickedCancel())
						.children('Cancel'),
					Button(h, { type: 'submit' })
						.disabled(pending)
						.children(pending ? 'Saving…' : submitLabel),
				),
			)
	},
})

// The dialog's title and description (the React form's header): draw it first in the dialog content, before the form.
export const RepositorySourceSetupHeader = <Msg>(h: Html.H<Msg>, dialog: DialogParts, input: { hostName: string }) =>
	DialogHeader(h).children(
		DialogTitle(h, dialog, { class: 'flex items-center gap-2' }).children(
			Icon(h, 'FolderGit2', FolderGit2, { class: 'size-4' }),
			` Set up repositories on ${input.hostName}`,
		),
		DialogDescription(h, dialog).children(
			'HumanLayer creates separate worktrees for this task. Choose where Git data should come from on this machine.',
		),
	)

// The content of the dialog while the sources load.
const LoadingSources = <Msg>(h: Html.H<Msg>) =>
	h.div
		.attrs({ role: 'status' })
		.class('flex items-center gap-2 py-8 text-sm text-muted-foreground')
		.children(
			Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-4 animate-spin' }),
			' Loading repository sources…',
		)

// The dialog's content when the sources could not load: `children: RepositorySourceLoadFailure(h, dialog, { onCancel, onRetry })`.
const RepositorySourceLoadFailure = <Msg>(
	h: Html.H<Msg>,
	dialog: DialogParts,
	input: { readonly onCancel: Msg; readonly onRetry: Msg },
) => [
	DialogHeader(h).children(DialogTitle(h, dialog).children('Repository sources unavailable')),
	h.p.class('text-sm text-destructive').children('Could not load repository sources for this host.'),
	DialogFooter(h).children(
		Button(h, { variant: 'secondary' }).on('click', input.onCancel).children('Close'),
		Button(h).on('click', input.onRetry).children('Retry'),
	),
]

const DIALOG_CONTENT_CLASS = 'flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl'

const Scope = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal('task'),
		taskId: Schema.String,
		repositories: Schema.Array(SourceRepository),
	}),
	Schema.Struct({
		kind: Schema.Literal('project'),
		projectId: Schema.String,
		repositories: Schema.Array(SourceRepository),
		mode: Schema.Literals(['launch', 'settings']),
	}),
])
type Scope = typeof Scope.Type

const SourcesState = Schema.Struct({
	isPending: Schema.Boolean,
	isError: Schema.Boolean,
	sources: Schema.optional(SourceSelections),
})
type SourcesState = typeof SourcesState.Type

const WiredProps = Schema.Struct({
	scope: Scope,
	hostId: Schema.String,
	hostName: Schema.optional(Schema.NullOr(Schema.String)),
	submitLabel: Schema.optional(Schema.String),
})

const WiredEvents = UiSchema.TaggedEnum({
	// `onCancel()`.
	Cancelled: {},
	// `onSaved()`: the sources were saved and their query refreshed.
	Saved: {},
})

const WiredMessage = UiSchema.TaggedEnum({
	ChangedSources: { state: SourcesState },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedAliasName: { name: Schema.NullOr(Schema.String) },
	ChangedOnlineHostName: { name: Schema.NullOr(Schema.String) },
	RequestedCloseDialog: {},
	ClickedClose: {},
	ClickedRetry: {},
	CancelledForm: {},
	RequestedSaveForm: { sources: SourceSelections },
	SucceededSaveSources: {},
	FailedSaveSources: { reason: Schema.NullOr(Schema.String) },
	SucceededRefreshSources: {},
	FailedRefreshSources: { reason: Schema.NullOr(Schema.String) },
})

const sourcesQueryKey = (scope: Scope, hostId: string) => {
	const { queryClient: api } = readApi()
	return scope.kind === 'task'
		? api.projectWorkspaces.repositorySources.get.queryOptions({ input: { taskId: scope.taskId, hostId } }).queryKey
		: api.projects.v2.repositorySources.get.queryOptions({ input: { projectId: scope.projectId, hostId } }).queryKey
}

const upsertSources = (scope: Scope, hostId: string, sources: SourceSelections): Effect.Effect<unknown, Error> => {
	const { queryClient: api } = readApi()
	return scope.kind === 'task'
		? mutate(api.projectWorkspaces.repositorySources.upsert.mutationOptions(), {
				taskId: scope.taskId,
				hostId,
				sources,
			})
		: mutate(api.projects.v2.repositorySources.upsert.mutationOptions(), {
				projectId: scope.projectId,
				hostId,
				sources,
			})
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : null)

const SaveSources = Command.make(
	'app/repository-source-setup/SaveSources',
	{ args: { scope: Scope, hostId: Schema.String, sources: SourceSelections } },
	({ scope, hostId, sources }) =>
		Effect.suspend(() => upsertSources(scope, hostId, sources)).pipe(
			Effect.match({
				onSuccess: () => WiredMessage.SucceededSaveSources(),
				onFailure: (error) => WiredMessage.FailedSaveSources({ reason: reasonOf(error) }),
			}),
		),
)

const RefreshSources = Command.make(
	'app/repository-source-setup/RefreshSources',
	{ args: { scope: Scope, hostId: Schema.String } },
	({ scope, hostId }) =>
		Effect.tryPromise(() => readQueryClient().invalidateQueries({ queryKey: sourcesQueryKey(scope, hostId) })).pipe(
			Effect.match({
				onSuccess: () => WiredMessage.SucceededRefreshSources(),
				onFailure: (error) => WiredMessage.FailedRefreshSources({ reason: reasonOf(error.cause) }),
			}),
		),
)

const RefetchSources = Command.make(
	'app/repository-source-setup/RefetchSources',
	{ args: { scope: Scope, hostId: Schema.String } },
	({ scope, hostId }) =>
		Effect.promise(() =>
			readQueryClient().refetchQueries({ queryKey: sourcesQueryKey(scope, hostId), exact: true }),
		).pipe(Effect.as(Component.noop)),
)

const ToastSaveFailure = Command.make(
	'app/repository-source-setup/ToastSaveFailure',
	{ args: { reason: Schema.NullOr(Schema.String) } },
	({ reason }) =>
		Effect.sync(() => {
			toast.error('Failed to save repository sources', { description: reason ?? undefined })
		}).pipe(Effect.as(Component.noop)),
)

const ToastSourcesUpdated = Command.make('app/repository-source-setup/ToastSourcesUpdated', {}, () =>
	Effect.sync(() => {
		toast.success('Repository sources updated')
	}).pipe(Effect.as(Component.noop)),
)

const toSourcesState = (result: {
	isPending: boolean
	isError: boolean
	data: { sources: SourceSelections } | undefined
}): SourcesState => ({ isPending: result.isPending, isError: result.isError, sources: result.data?.sources })

const sourcesStream = (scope: 'task' | 'project', id: string, hostId: string): Stream.Stream<SourcesState> =>
	scope === 'task'
		? apiQueryStream((api) =>
				api.queryClient.projectWorkspaces.repositorySources.get.queryOptions({ input: { taskId: id, hostId } }),
			).pipe(Stream.map(toSourcesState))
		: apiQueryStream((api) =>
				api.queryClient.projects.v2.repositorySources.get.queryOptions({ input: { projectId: id, hostId } }),
			).pipe(Stream.map(toSourcesState))

const WiredDef = Html.component({
	name: 'RepositorySourceDialog',
	props: WiredProps,
	model: Schema.Struct({
		sources: SourcesState,
		localHostId: Schema.NullOr(Schema.String),
		aliasName: Schema.NullOr(Schema.String),
		onlineHostName: Schema.NullOr(Schema.String),
		// `mutation.isPending`.
		pending: Schema.Boolean,
	}),
	message: WiredMessage,
	events: WiredEvents,
})

const scopeIdOf = (scope: Scope) => (scope.kind === 'task' ? scope.taskId : scope.projectId)

// The dialog of both wired variants: `Task...Wired` and `...DialogWired` below build its props.
const RepositorySourceDialog = WiredDef.make({
	init: ($) =>
		$.set({
			sources: { isPending: true, isError: false, sources: undefined },
			localHostId: null,
			aliasName: null,
			onlineHostName: null,
			pending: false,
		}),
	update: {
		ChangedSources: ($, { state }) => $.evolve({ sources: state }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedAliasName: ($, { name }) => $.evolve({ aliasName: name }),
		ChangedOnlineHostName: ($, { name }) => $.evolve({ onlineHostName: name }),
		RequestedCloseDialog: ($) => ($.model.pending ? $.model : $.emit(WiredEvents.Cancelled())),
		ClickedClose: ($) => $.emit(WiredEvents.Cancelled()),
		ClickedRetry: ($) => $.run(RefetchSources.make({ scope: $.props.scope, hostId: $.props.hostId })),
		CancelledForm: ($) => $.emit(WiredEvents.Cancelled()),
		RequestedSaveForm: ($, { sources }) =>
			$.evolve({ pending: true }).run(
				SaveSources.make({ scope: $.props.scope, hostId: $.props.hostId, sources }),
			),
		SucceededSaveSources: ($) =>
			$.evolve({ pending: false }).run(RefreshSources.make({ scope: $.props.scope, hostId: $.props.hostId })),
		FailedSaveSources: ($, { reason }) => $.evolve({ pending: false }).run(ToastSaveFailure.make({ reason })),
		SucceededRefreshSources: ($) => {
			const saved = $.emit(WiredEvents.Saved())
			const { scope } = $.props
			return scope.kind === 'project' && scope.mode === 'settings'
				? saved.run(ToastSourcesUpdated.make({}))
				: saved
		},
		FailedRefreshSources: ($, { reason }) => $.run(ToastSaveFailure.make({ reason })),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(Stream.map((localHostId) => WiredMessage.ChangedLocalHostId({ localHostId }))),
		),
		Subscription.make('host-alias', [props.hostId], ([hostId]) =>
			hostAliasesStream().pipe(
				Stream.map((result) => result.data?.find((alias) => alias.hostId === hostId)?.displayName ?? null),
				Stream.changes,
				Stream.map((name) => WiredMessage.ChangedAliasName({ name })),
			),
		),
		Subscription.make('online-host-name', [props.hostId], ([hostId]) =>
			syncLiveQueryStream((q, { onlineHostsCollection }) =>
				q
					.from({ hosts: onlineHostsCollection })
					.where(({ hosts }) => eq(hosts.host_id, hostId))
					.select(({ hosts }) => ({ name: hosts.host_name })),
			).pipe(
				Stream.map((read) => read.data?.[0]?.name ?? null),
				Stream.changes,
				Stream.map((name) => WiredMessage.ChangedOnlineHostName({ name })),
			),
		),
		Subscription.make('sources', [props.scope.kind, scopeIdOf(props.scope), props.hostId], ([kind, id, hostId]) =>
			sourcesStream(kind, id, hostId).pipe(Stream.map((state) => WiredMessage.ChangedSources({ state }))),
		),
	],
	view: (h, model) => {
		const { scope, hostId } = h.props
		const hostName = h.props.hostName ?? model.aliasName ?? model.onlineHostName ?? hostId.slice(0, 8)
		const isColocated = isDesktop() && isColocatedHost(model.localHostId, hostId)
		const { sources } = model.sources

		return Dialog(h, {
			props: { open: true, finalFocus: false },
			onEmit: { RequestedOpen: () => undefined, RequestedClose: () => WiredMessage.RequestedCloseDialog() },
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: DIALOG_CONTENT_CLASS,
					children: model.sources.isPending
						? [LoadingSources(h)]
						: model.sources.isError || !sources
							? RepositorySourceLoadFailure(h, dialog, {
									onCancel: WiredMessage.ClickedClose(),
									onRetry: WiredMessage.ClickedRetry(),
								})
							: [
									RepositorySourceSetupHeader(h, dialog, { hostName }),
									scope.kind === 'task'
										? RepositorySourceSetupForm(h, {
												key: `${scope.taskId}:${hostId}`,
												props: {
													repositories: scope.repositories,
													hostName,
													initialSources: sources,
													isColocated,
													pending: model.pending,
													submitLabel: h.props.submitLabel ?? 'Save & launch',
												},
												onEmit: {
													Cancelled: () => WiredMessage.CancelledForm(),
													RequestedSave: ({ sources: saved }) =>
														WiredMessage.RequestedSaveForm({ sources: saved }),
												},
											})
										: RepositorySourceSetupForm(h, {
												key: `${scope.projectId}:${hostId}:${scope.mode}`,
												props: {
													repositories: scope.repositories,
													hostName,
													initialSources: sources,
													isColocated,
													allowUnknown: scope.mode === 'settings',
													pending: model.pending,
													submitLabel: scope.mode === 'launch' ? 'Save & launch' : 'Save',
												},
												onEmit: {
													Cancelled: () => WiredMessage.CancelledForm(),
													RequestedSave: ({ sources: saved }) =>
														WiredMessage.RequestedSaveForm({ sources: saved }),
												},
											}),
								],
				}) ?? h.text(''),
		})
	},
})

type WiredOnEmit<Msg> = {
	readonly Cancelled: () => Msg | undefined
	readonly Saved: () => Msg | undefined
}

/**
 * Uses the immutable repository membership captured in the task's workspace.
 * Draw it as `TaskRepositorySourceSetupDialogWired(h, { key?, props: { taskId, repositories, hostId, hostName?, submitLabel? }, onEmit: { Cancelled, Saved } })`:
 * `onCancel` is `Cancelled` and `onSaved` is `Saved` (not awaited).
 */
export const TaskRepositorySourceSetupDialogWired = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: TaskRepositorySourceSetupDialogWiredProps
		readonly onEmit: WiredOnEmit<Msg>
	},
) =>
	RepositorySourceDialog(h, {
		key: input.key,
		props: {
			scope: { kind: 'task', taskId: input.props.taskId, repositories: input.props.repositories },
			hostId: input.props.hostId,
			hostName: input.props.hostName,
			submitLabel: input.props.submitLabel,
		},
		onEmit: input.onEmit,
	})

/**
 * Draw it as `RepositorySourceSetupDialogWired(h, { key?, props: { project, hostId, hostName?, mode }, onEmit: { Cancelled, Saved } })`:
 * `onCancel` is `Cancelled` and `onSaved` is `Saved` (not awaited).
 */
export const RepositorySourceSetupDialogWired = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string
		readonly props: RepositorySourceSetupDialogWiredProps
		readonly onEmit: WiredOnEmit<Msg>
	},
) =>
	RepositorySourceDialog(h, {
		key: input.key,
		props: {
			scope: {
				kind: 'project',
				projectId: input.props.project.id,
				repositories: input.props.project.repositories,
				mode: input.props.mode,
			},
			hostId: input.props.hostId,
			hostName: input.props.hostName,
		},
		onEmit: input.onEmit,
	})

export interface RepositorySourceRecoveryDialogInput<Msg> {
	readonly key?: string
	readonly repository: { repositoryIdentity: string; default: boolean; sourcePath: string | null }
	readonly hostName: string
	readonly isColocated: boolean
	readonly pending: boolean
	readonly onCancel: Msg
	readonly onSave: (source: Exclude<SourceSelection, { kind: 'unknown' }>) => Msg
}

// Draw it as `RepositorySourceRecoveryDialog(h, { key?, repository, hostName, isColocated, pending, onCancel: msg, onSave: (source) => msg })`.
export const RepositorySourceRecoveryDialog = <Msg>(
	h: Html.H<Msg>,
	input: RepositorySourceRecoveryDialogInput<Msg>,
) => {
	const { repository } = input
	const initialSources: SourceSelections = {
		[repository.repositoryIdentity]: { kind: 'filesystem', path: repository.sourcePath ?? '' },
	}
	return Dialog(h, {
		key: input.key,
		props: { open: true, finalFocus: false },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => (input.pending ? undefined : input.onCancel),
		},
		view: (dialog) =>
			DialogContent(h, dialog, {
				class: DIALOG_CONTENT_CLASS,
				children: [
					RepositorySourceSetupHeader(h, dialog, { hostName: input.hostName }),
					RepositorySourceSetupForm(h, {
						key: `${repository.repositoryIdentity}:${repository.sourcePath ?? ''}`,
						props: {
							repositories: [repository],
							hostName: input.hostName,
							initialSources,
							isColocated: input.isColocated,
							pending: input.pending,
							submitLabel: 'Save & retry',
						},
						onEmit: {
							Cancelled: () => input.onCancel,
							RequestedSave: ({ sources }) => {
								const source = sources[repository.repositoryIdentity]
								if (!source || source.kind === 'unknown') {
									return undefined
								}
								return input.onSave(source)
							},
						},
					}),
				],
			}) ?? h.text(''),
	})
}
