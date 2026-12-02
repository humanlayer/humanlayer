import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { DiscoveredGitRepository, FileMatch } from '@humanlayer/riptide-electron-rpc'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command as CommandOwner,
	type CommandItemData,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	type CommandParts,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Check, Folder, GitBranch, Search } from 'lucide'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { isPathLikeQuery, searchPathQuery } from '@/integrations/desktop/filesystem'
import { isDesktop } from '@/lib/utils'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

import {
	debouncedDirectoryStream,
	discoverRepositoryDirectory,
	type RepositoryDiscoveryQuery,
	type RepositoryDiscoveryResult,
	repositoryDiscoveryQueryStream,
	repositoryDiscoveryState,
	retryRepositoryDiscovery,
} from './useRepositoryDiscovery.ui'

export interface ProjectGitHubRepository extends GitHubRepositoryOption {
	readonly defaultBranch: string
}

export interface ProjectRepositorySelection {
	readonly path: string | null
	readonly remoteUrl: string
	readonly defaultBranch: string
	readonly remotes: ReadonlyArray<{ name: string; url: string }>
}

export function repositoryRemoteChoices(repository: DiscoveredGitRepository, identities?: ReadonlySet<string>) {
	const choices = new Map<string, { name: string; url: string }>()
	for (const remote of repository.remotes) {
		const identity = normalizeRepositoryIdentity(remote.url)
		if (!identity || (identities && !identities.has(identity))) continue
		const existing = choices.get(identity)
		if (existing) existing.name += ` / ${remote.name}`
		else choices.set(identity, { ...remote })
	}
	return [...choices.values()]
}

export function repositoryStatus(repository: ProjectGitHubRepository, added: boolean) {
	if (repository.archived) return 'Archived'
	if (added) return 'Added'
	return repository.defaultBranch
}

/** Resolve only the clicked directory; discovered children remain browseable results. */
export function directorySelection(
	selectedPath: string,
	result: Awaited<ReturnType<typeof discoverRepositoryDirectory>>,
	identities?: ReadonlySet<string>,
): ProjectRepositorySelection | string {
	if (result.status === 'invalid') return result.message
	const repository = result.repositories.find((entry) => (entry.path.replace(/\/+$/, '') || '/') === selectedPath)
	if (!repository) return `${selectedPath} is not a Git repository. Choose a repository below or browse its children.`
	if (repository.remotes.length === 0)
		return `${selectedPath} is a Git repository with no remote configured. Add a Git remote, then retry discovery.`
	const choices = repositoryRemoteChoices(repository, identities)
	if (choices.length > 1)
		return `${selectedPath} has multiple remotes. Choose a remote in the repository row, then select that repository.`
	const remoteUrl = choices[0]?.url
	if (!remoteUrl) return `${selectedPath} has no supported remote matching this project.`
	return { ...repository, remoteUrl }
}

export function localRepositoryRows(
	result: RepositoryDiscoveryResult | undefined,
	remoteByPath: Readonly<Record<string, string>>,
	stagedIdentities: ReadonlySet<string>,
	locationRepositoryIdentities?: ReadonlySet<string>,
) {
	const selectedRemote = (repository: DiscoveredGitRepository) => {
		const choices = repositoryRemoteChoices(repository, locationRepositoryIdentities)
		const available = choices.filter(
			(remote) => !stagedIdentities.has(normalizeRepositoryIdentity(remote.url) ?? ''),
		)
		return (
			available.find((remote) => remote.url === remoteByPath[repository.path]) ??
			available.find((remote) => remote.name.split(' / ').includes('origin')) ??
			available[0] ??
			choices[0]
		)?.url
	}
	return (result?.status === 'ok' ? result.repositories : [])
		.filter((repository) => selectedRemote(repository) !== undefined)
		.map((repository) => {
			const remoteUrl = selectedRemote(repository) ?? ''
			const displayName = normalizeRepositoryIdentity(remoteUrl)?.split('/').slice(1).join('/') ?? repository.name
			return { ...repository, remoteUrl, displayName }
		})
		.sort(
			(left, right) =>
				left.displayName.localeCompare(right.displayName, undefined, { sensitivity: 'base' }) ||
				left.path.localeCompare(right.path),
		)
}

type Discover = (directory: string) => Promise<ReadonlyArray<DiscoveredGitRepository>>

// The result of the typed directory's `useQuery`, tagged with the directory it ran for: a result for another is not the current one's.
interface PathsQuery {
	readonly path: string
	readonly query: { readonly data: ReadonlyArray<FileMatch> | undefined }
}

const GitHubRepositorySchema = Schema.Struct({
	connectionId: Schema.String,
	repositoryId: Schema.String,
	fullName: Schema.String,
	accountLogin: Schema.String,
	private: Schema.Boolean,
	archived: Schema.Boolean,
	defaultBranch: Schema.String,
})

export const ProjectRepositoryPickerProps = Schema.Struct({
	githubRepositories: Schema.Array(GitHubRepositorySchema),
	githubRepositoriesLoading: Schema.Boolean,
	githubError: Schema.optional(Schema.String),
	githubConnected: Schema.optional(Schema.Boolean),
	discoverRepositories: opaque<Discover>(),
	stagedIdentities: opaque<ReadonlySet<string>>(),
	// The React picker drew a plain disabled button instead of itself: its state starts over when it is enabled again.
	disabled: Schema.Boolean,
	locationRepositoryIdentities: Schema.optional(opaque<ReadonlySet<string>>()),
})
type Props = typeof ProjectRepositoryPickerProps.Type

export const ProjectRepositoryPickerEvents = UiSchema.TaggedEnum({
	// `onSelect(repository)`.
	Selected: { repository: opaque<ProjectRepositorySelection>() },
})

export const ProjectRepositoryPickerMessage = UiSchema.TaggedEnum({
	ChangedOpenPopover: { open: Schema.Boolean },
	// From the body, through `$.send`.
	UpdatedSearch: { search: Schema.String },
	PickedItem: { value: Schema.String },
	PickedRemote: { path: Schema.String, remoteUrl: Schema.String },
	RequestedRetryDiscovery: {},
	ChangedDisabled: { disabled: Schema.Boolean },
	DebouncedDiscoveryDirectory: { directory: Schema.String },
	ChangedDiscovery: { query: opaque<RepositoryDiscoveryQuery>() },
	DebouncedPath: { path: Schema.String },
	ChangedPaths: { query: opaque<PathsQuery>() },
	SucceededCheckDirectory: {
		selectedPath: Schema.String,
		version: Schema.Number,
		result: opaque<RepositoryDiscoveryResult>(),
	},
	FailedCheckDirectory: { selectedPath: Schema.String, version: Schema.Number },
})
type Message = typeof ProjectRepositoryPickerMessage.Type
const Msg = ProjectRepositoryPickerMessage

const DIRECTORY_CACHE_STALE_MS = 30_000
const PATHS_DEBOUNCE = '300 millis'

// `queryClient.fetchQuery` of the clicked directory: the same cache entry the typed path's discovery reads.
const CheckDirectory = Command.make(
	'app/projects/CheckRepositoryDirectory',
	{ args: { selectedPath: Schema.String, version: Schema.Number, discover: opaque<Discover>() } },
	({ selectedPath, version, discover }) =>
		Effect.tryPromise(() =>
			readQueryClient().fetchQuery({
				queryKey: ['project-repository-discovery', selectedPath],
				queryFn: () => discoverRepositoryDirectory(selectedPath, discover),
				staleTime: DIRECTORY_CACHE_STALE_MS,
				retry: false,
			}),
		).pipe(
			Effect.match({
				onSuccess: (result) => Msg.SucceededCheckDirectory({ selectedPath, version, result }),
				onFailure: () => Msg.FailedCheckDirectory({ selectedPath, version }),
			}),
		),
)

const RetryDiscovery = Command.make(
	'app/projects/RetryRepositoryDiscovery',
	{ args: { directory: Schema.String } },
	({ directory }) => retryRepositoryDiscovery(directory).pipe(Effect.as(Component.noop)),
)

const pathsQueryStream = (debouncedPath: string): Stream.Stream<PathsQuery> =>
	queryStream({
		queryKey: ['project-repository-paths', debouncedPath],
		queryFn: () => searchPathQuery(debouncedPath),
		enabled: true,
	}).pipe(Stream.map((query) => ({ path: debouncedPath, query })))

export const isAdded = (staged: ReadonlySet<string>, url: string) => {
	const identity = normalizeRepositoryIdentity(url)
	return identity !== undefined && staged.has(identity)
}

const pathOf = (search: string) => {
	const query = search.trim()
	return isDesktop() && isPathLikeQuery(query) ? query : ''
}

type LocalRow = ReturnType<typeof localRepositoryRows>[number]

// Everything the popover body draws, and what `PickedItem` looks its value up in.
export interface ProjectRepositoryPickerView {
	readonly triggerId: string
	readonly listId: string
	readonly localDiscovery: boolean
	readonly search: string
	readonly query: string
	readonly path: string
	readonly feedback: string | null
	readonly discovery: ReturnType<typeof repositoryDiscoveryState>
	readonly localRepositories: ReadonlyArray<LocalRow>
	readonly directories: ReadonlyArray<FileMatch>
	readonly githubRepositories: ReadonlyArray<ProjectGitHubRepository>
	readonly githubMatches: ReadonlyArray<ProjectGitHubRepository>
	readonly githubRepositoriesLoading: boolean
	readonly githubError: string | undefined
	readonly githubConnected: boolean | undefined
	readonly pastedIdentity: string | undefined
	readonly stagedIdentities: ReadonlySet<string>
	readonly locationRepositoryIdentities: ReadonlySet<string> | undefined
	readonly items: ReadonlyArray<CommandItemData>
}

const ProjectRepositoryPickerModel = Schema.Struct({
	open: Schema.Boolean,
	search: Schema.String,
	remoteByPath: Schema.Record(Schema.String, Schema.String),
	feedback: Schema.NullOr(Schema.String),
	selectionVersion: Schema.Number,
	triggerId: Schema.String,
	discoveryDirectory: Schema.String,
	discovery: opaque<RepositoryDiscoveryQuery | undefined>(),
	debouncedPath: Schema.String,
	paths: opaque<PathsQuery | undefined>(),
})
type Model = typeof ProjectRepositoryPickerModel.Type

const GROUP_DISK = 'disk'
const GROUP_DIRECTORIES = 'directories'
const GROUP_GITHUB = 'github'
const GROUP_PASTED = 'pasted'

const pickerView = (props: Props, model: Model): ProjectRepositoryPickerView => {
	const query = model.search.trim()
	const localDiscovery = isDesktop()
	const path = pathOf(model.search)
	const discovery = repositoryDiscoveryState({
		directory: model.open ? path : '',
		debouncedDirectory: model.discoveryDirectory,
		query: model.discovery,
	})
	const localRepositories = localRepositoryRows(
		discovery.result,
		model.remoteByPath,
		props.stagedIdentities,
		props.locationRepositoryIdentities,
	)
	const githubMatches = path
		? []
		: props.githubRepositories.filter((repo) => repo.fullName.toLowerCase().includes(query.toLowerCase()))
	const pastedIdentity = path || props.locationRepositoryIdentities ? undefined : normalizeRepositoryIdentity(query)
	const directories =
		localDiscovery && model.debouncedPath === path && model.paths?.path === model.debouncedPath
			? (model.paths.query.data ?? []).filter((entry) => entry.is_directory)
			: []
	const added = (url: string) => isAdded(props.stagedIdentities, url)
	// In the order the groups are drawn: cmdk's items are read from the markup, the kit's from this list.
	const items: Array<CommandItemData> = []
	if (path) {
		for (const repository of localRepositories) {
			items.push({ value: `repo:${repository.path}`, group: GROUP_DISK, disabled: added(repository.remoteUrl) })
		}
	}
	for (const directory of directories) {
		items.push({ value: `path:${directory.path}`, group: GROUP_DIRECTORIES })
	}
	if (!path && !props.locationRepositoryIdentities) {
		for (const repository of githubMatches) {
			items.push({
				value: `github:${repository.connectionId}:${repository.repositoryId}`,
				group: GROUP_GITHUB,
				disabled: repository.archived || added(`https://github.com/${repository.fullName}.git`),
			})
		}
	}
	if (pastedIdentity) {
		items.push({ value: 'pasted-remote', group: GROUP_PASTED, disabled: added(query) })
	}
	return {
		triggerId: model.triggerId,
		listId: `${model.triggerId}-list`,
		localDiscovery,
		search: model.search,
		query,
		path,
		feedback: model.feedback,
		discovery,
		localRepositories,
		directories,
		githubRepositories: props.githubRepositories,
		githubMatches,
		githubRepositoriesLoading: props.githubRepositoriesLoading,
		githubError: props.githubError,
		githubConnected: props.githubConnected,
		pastedIdentity,
		stagedIdentities: props.stagedIdentities,
		locationRepositoryIdentities: props.locationRepositoryIdentities,
		items,
	}
}

const initialModel = (triggerId: string): Model => ({
	open: false,
	search: '',
	remoteByPath: {},
	feedback: null,
	selectionVersion: 0,
	triggerId,
	discoveryDirectory: '',
	discovery: undefined,
	debouncedPath: '',
	paths: undefined,
})

const ProjectRepositoryPickerDef = Html.component({
	name: 'ProjectRepositoryPicker',
	props: ProjectRepositoryPickerProps,
	model: ProjectRepositoryPickerModel,
	message: ProjectRepositoryPickerMessage,
	events: ProjectRepositoryPickerEvents,
	shares: {
		value: ({ props, model }) => pickerView(props, model),
		receives: ['UpdatedSearch', 'PickedItem', 'PickedRemote', 'RequestedRetryDiscovery'],
	},
	restore: false,
})

// What a pick of `value` did in React: `select`, or the directory flow.
const pickedItem = (
	$: Component.Update<Model, Message, typeof ProjectRepositoryPickerEvents.Type, Props>,
	value: string,
) => {
	const view = pickerView($.props, $.model)
	const select = (repository: ProjectRepositorySelection) =>
		$.evolve({
			selectionVersion: (version) => version + 1,
			feedback: null,
			// Keep a containing directory open so several repositories can be selected.
			search: repository.path === null ? '' : $.model.search,
		}).emit(ProjectRepositoryPickerEvents.Selected({ repository }))
	if (value === 'pasted-remote') {
		return select({ path: null, remoteUrl: view.query, defaultBranch: 'main', remotes: [] })
	}
	const repo = view.localRepositories.find((entry) => `repo:${entry.path}` === value)
	if (repo !== undefined) {
		return select({
			path: repo.path,
			remoteUrl: repo.remoteUrl,
			defaultBranch: repo.defaultBranch,
			remotes: repo.remotes,
		})
	}
	const github = view.githubMatches.find((entry) => `github:${entry.connectionId}:${entry.repositoryId}` === value)
	if (github !== undefined) {
		return select({
			path: null,
			remoteUrl: `https://github.com/${github.fullName}.git`,
			defaultBranch: github.defaultBranch,
			remotes: [],
		})
	}
	const directory = view.directories.find((entry) => `path:${entry.path}` === value)
	if (directory === undefined || !isDesktop()) {
		return $.model
	}
	const selectedPath = directory.path.replace(/\/+$/, '') || '/'
	const version = $.model.selectionVersion + 1
	return $.evolve({
		selectionVersion: version,
		feedback: `Checking ${selectedPath}...`,
		search: `${selectedPath.replace(/\/$/, '')}/`,
	}).run(CheckDirectory.make({ selectedPath, version, discover: $.props.discoverRepositories }))
}

// The picker's state and the popover's parts. Draw it with the trigger's parent as the view closure, as `Popover` is drawn:
//   ProjectRepositoryPicker(h, {
//     props: { githubRepositories, githubRepositoriesLoading, githubError?, githubConnected?, discoverRepositories, stagedIdentities, disabled, locationRepositoryIdentities? },
//     onEmit: { Selected: ({ repository }) => msg },
//     view: (picker) => parent.children(..., ProjectRepositoryPickerContent(h, picker), ProjectRepositoryPickerTrigger(h, picker), ...),
//   })
// The popup is a top-layer popover drawn before the trigger in the trigger's parent. `portalContainer` has no counterpart.
// When `disabled` is true the trigger is the plain disabled button and the state starts over, as the React picker unmounted.
export const ProjectRepositoryPicker = ProjectRepositoryPickerDef.make({
	init: () => initialModel(`project-repository-picker-${crypto.randomUUID()}`),
	update: {
		ChangedOpenPopover: ($, { open }) =>
			open
				? $.evolve({
						selectionVersion: (version) => version + 1,
						feedback: null,
						open,
						// The directory results mounted with the popup: their debounce started from the typed path.
						debouncedPath: pathOf($.model.search),
						paths: undefined,
					})
				: $.evolve({ selectionVersion: (version) => version + 1, feedback: null, open }),
		UpdatedSearch: ($, { search }) =>
			$.evolve({ selectionVersion: (version) => version + 1, feedback: null, search }),
		PickedItem: ($, { value }) => pickedItem($, value),
		PickedRemote: ($, { path, remoteUrl }) =>
			$.evolve({
				selectionVersion: (version) => version + 1,
				remoteByPath: (current) => ({ ...current, [path]: remoteUrl }),
			}),
		RequestedRetryDiscovery: ($) => $.run(RetryDiscovery.make({ directory: $.model.discoveryDirectory })),
		ChangedDisabled: ($, { disabled }) => (disabled ? $.set(initialModel($.model.triggerId)) : $.model),
		DebouncedDiscoveryDirectory: ($, { directory }) => $.evolve({ discoveryDirectory: directory }),
		ChangedDiscovery: ($, { query }) => $.evolve({ discovery: query }),
		DebouncedPath: ($, { path }) => $.evolve({ debouncedPath: path }),
		ChangedPaths: ($, { query }) => $.evolve({ paths: query }),
		SucceededCheckDirectory: ($, { selectedPath, version, result }) => {
			const current = version === $.model.selectionVersion
			const selection = directorySelection(selectedPath, result, $.props.locationRepositoryIdentities)
			if (typeof selection === 'string') {
				return current ? $.evolve({ feedback: selection }) : $.model
			}
			const selected = !isAdded($.props.stagedIdentities, selection.remoteUrl)
			if (!current) {
				return selected ? $.emit(ProjectRepositoryPickerEvents.Selected({ repository: selection })) : $.model
			}
			const closed = $.evolve({ selectionVersion: (next) => next + 1, feedback: null, open: false })
			return selected ? closed.emit(ProjectRepositoryPickerEvents.Selected({ repository: selection })) : closed
		},
		FailedCheckDirectory: ($, { selectedPath, version }) =>
			version === $.model.selectionVersion
				? $.evolve({
						feedback: `Could not search ${selectedPath}. Check that it is accessible on this computer and retry discovery.`,
					})
				: $.model,
	},
	subscriptions: ({ props, model }) => {
		const active = !props.disabled && isDesktop()
		const directory = model.open ? pathOf(model.search) : ''
		const trimmed = model.discoveryDirectory.trim()
		return [
			Subscription.make('disabled', [props.disabled], ([disabled]) =>
				Stream.make(Msg.ChangedDisabled({ disabled })),
			),
			active &&
				Subscription.make('discovery-debounce', [directory], ([typed]) =>
					debouncedDirectoryStream(typed).pipe(
						Stream.map((debounced) => Msg.DebouncedDiscoveryDirectory({ directory: debounced })),
					),
				),
			active &&
				trimmed.length > 0 &&
				Subscription.make('discovery', [trimmed], ([searched]) =>
					repositoryDiscoveryQueryStream(searched, props.discoverRepositories).pipe(
						Stream.map((query) => Msg.ChangedDiscovery({ query })),
					),
				),
			active &&
				model.open &&
				Subscription.make('paths-debounce', [pathOf(model.search)], ([typed]) =>
					Stream.fromEffect(Effect.sleep(PATHS_DEBOUNCE).pipe(Effect.as(typed))).pipe(
						Stream.map((path) => Msg.DebouncedPath({ path })),
					),
				),
			active &&
				model.open &&
				model.debouncedPath.length > 0 &&
				Subscription.make('paths', [model.debouncedPath], ([debounced]) =>
					pathsQueryStream(debounced).pipe(Stream.map((query) => Msg.ChangedPaths({ query }))),
				),
		]
	},
	parts: (p, model) =>
		p.child(Popover, {
			props: {
				open: model.open && !p.props.disabled,
				align: 'start',
				sideOffset: 4,
				collisionPadding: 12,
				triggerId: model.triggerId,
			},
			onEmit: { ChangedOpen: ({ open }) => Msg.ChangedOpenPopover({ open }) },
			parts: (popover) => ({
				popover,
				triggerId: model.triggerId,
				listId: `${model.triggerId}-list`,
				disabled: p.props.disabled,
				localDiscovery: isDesktop(),
				restricted: p.props.locationRepositoryIdentities !== undefined,
			}),
		}),
})

export type ProjectRepositoryPickerParts = Component.Headless.Parts<typeof ProjectRepositoryPicker>

const TRIGGER_CLASS =
	'h-7 w-full justify-start gap-2 px-2 text-xs normal-case tracking-normal font-normal text-muted-foreground'

// `<PopoverTrigger asChild><Button .../></PopoverTrigger>`, or the plain disabled button of a disabled picker.
export const ProjectRepositoryPickerTrigger = <M>(h: Html.H<M>, picker: ProjectRepositoryPickerParts) => {
	if (picker.disabled) {
		return Button(h, { type: 'button', variant: 'outline', class: 'h-7 w-full justify-start px-2 text-xs' })
			.attrs({ role: 'combobox', 'aria-label': 'Find repositories', 'aria-expanded': 'false' })
			.disabled(true)
			.children('Search repositories')
	}
	const label = !picker.localDiscovery
		? 'Search GitHub repositories'
		: picker.restricted
			? 'Search repository folders'
			: 'Search a disk path or GitHub repository'
	return PopoverTrigger(
		picker.popover,
		Button(h, { type: 'button', variant: 'outline', class: TRIGGER_CLASS }).attrs({
			id: picker.triggerId,
			role: 'combobox',
			'aria-label': 'Find repositories',
			'aria-expanded': String(picker.popover.open),
			'aria-controls': picker.listId,
		}),
		{ disabled: false },
	).children(Icon(h, 'Search', Search, { class: 'size-4' }), label)
}

type BodyMessageType = typeof ProjectRepositoryPickerBodyMessage.Type
type BodyHtml = Html.H<BodyMessageType>

const ProjectRepositoryPickerBodyMessage = UiSchema.TaggedEnum({
	UpdatedSearchInput: { search: Schema.String },
	PickedCommandItem: { value: Schema.String },
	PickedRemoteChoice: { path: Schema.String, remoteUrl: Schema.String },
	ClickedRetryDiscovery: {},
})
const BodyMsg = ProjectRepositoryPickerBodyMessage

const STATUS_CLASS = 'px-2 py-2 text-xs text-muted-foreground'

const diskRow = (h: BodyHtml, command: CommandParts, view: ProjectRepositoryPickerView, repository: LocalRow) => {
	const { remoteUrl, displayName } = repository
	const choices = repositoryRemoteChoices(repository, view.locationRepositoryIdentities)
	const added = isAdded(view.stagedIdentities, remoteUrl)
	const row = h.div.class('flex min-w-0 items-center gap-2')
	const item = CommandItem(h, command, {
		value: `repo:${repository.path}`,
		disabled: added,
		class: 'min-w-0 flex-1',
		children: [
			added ? Icon(h, 'Check', Check) : Icon(h, 'GitBranch', GitBranch),
			h.span
				.class('grid min-w-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3')
				.children(
					h.span.class('truncate').attr('title', displayName).children(displayName),
					h.span
						.class('truncate text-xs opacity-70')
						.attr('title', repository.path)
						.children(repository.path),
				),
			h.span
				.class('max-w-24 shrink-0 truncate text-xs')
				.attr('title', repository.defaultBranch)
				.children(added ? 'Added' : repository.defaultBranch),
		],
	})
	if (choices.length <= 1) {
		return row.children(item).key(repository.path)
	}
	return Select(h, {
		key: repository.path,
		props: {
			items: choices.map((remote) => ({
				value: remote.url,
				label: `${remote.name}: ${remote.url}`,
				disabled: isAdded(view.stagedIdentities, remote.url),
			})),
			value: remoteUrl,
		},
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => undefined,
			Picked: ({ value }) => BodyMsg.PickedRemoteChoice({ path: repository.path, remoteUrl: value }),
		},
		view: (select) =>
			row.children(
				item,
				SelectContent(h, select, {
					class: 'rounded-none',
					children: choices.map((remote) =>
						SelectItem(h, select, {
							value: remote.url,
							class: 'rounded-none py-1 text-xs',
							children: [remote.name, ': ', remote.url],
						}).key(remote.url),
					),
				}),
				SelectTrigger(h, select, {
					size: 'sm',
					class: 'data-[size=sm]:h-7 min-w-0 max-w-[45%] rounded-none px-2 text-xs',
					children: [SelectValue(h, select)],
				}).attr('aria-label', `Repository remote for ${repository.path}`),
			),
	})
}

const diskResults = (h: BodyHtml, command: CommandParts, view: ProjectRepositoryPickerView) => {
	const { discovery } = view
	return CommandGroup(h, {
		group: GROUP_DISK,
		heading: 'Repositories on disk',
		children: [
			discovery.isChecking
				? h.p.attr('role', 'status').class(STATUS_CLASS).children('Searching this directory...')
				: undefined,
			discovery.result?.status === 'invalid'
				? h.div
						.class(STATUS_CLASS)
						.children(
							h.p.children(discovery.result.message),
							Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
								.on('click', BodyMsg.ClickedRetryDiscovery())
								.children('Retry discovery'),
						)
				: undefined,
			...view.localRepositories.map((repository) => diskRow(h, command, view, repository)),
			discovery.result?.status === 'ok' && view.localRepositories.length === 0
				? h.p.class(STATUS_CLASS).children('No repositories with remotes found here. Choose another directory.')
				: undefined,
		],
	}).key(GROUP_DISK)
}

const directoryResults = (h: BodyHtml, command: CommandParts, view: ProjectRepositoryPickerView) =>
	view.directories.length === 0
		? undefined
		: CommandGroup(h, {
				group: GROUP_DIRECTORIES,
				heading: 'Directories',
				children: view.directories.map((directory) =>
					CommandItem(h, command, {
						value: `path:${directory.path}`,
						children: [
							Icon(h, 'Folder', Folder),
							h.span.class('truncate').children(directory.display_path),
						],
					}).key(directory.path),
				),
			}).key(GROUP_DIRECTORIES)

const githubResults = (h: BodyHtml, command: CommandParts, view: ProjectRepositoryPickerView) => {
	const { githubRepositories, githubMatches, githubRepositoriesLoading, githubError, githubConnected } = view
	const orgSettingsUrl = getOrgSettingsUrl()
	return CommandGroup(h, {
		group: GROUP_GITHUB,
		heading: 'GitHub repositories',
		children: [
			!githubRepositoriesLoading && !githubError && !(githubConnected ?? githubRepositories.length > 0)
				? h.div.class('space-y-1 p-2').children(
						Button(h, {
							element: h.a.attrs({ href: orgSettingsUrl, target: '_blank', rel: 'noopener noreferrer' }),
							size: 'sm',
							variant: 'outline',
						}).children('Connect GitHub'),
						h.p
							.class('text-xs text-muted-foreground')
							.children(
								'An organization admin can connect GitHub in cloud settings. Select the same organization there.',
							),
					)
				: undefined,
			githubRepositoriesLoading
				? h.p.attr('role', 'status').class(STATUS_CLASS).children('Loading connected GitHub repositories...')
				: undefined,
			githubError
				? h.p.attr('role', 'alert').class('px-2 py-2 text-xs text-destructive').children(githubError)
				: undefined,
			...githubMatches.map((repository) => {
				const remoteUrl = `https://github.com/${repository.fullName}.git`
				const added = isAdded(view.stagedIdentities, remoteUrl)
				return CommandItem(h, command, {
					value: `github:${repository.connectionId}:${repository.repositoryId}`,
					disabled: repository.archived || added,
					children: [
						added ? Icon(h, 'Check', Check) : Icon(h, 'GitBranch', GitBranch),
						h.span.class('min-w-0 flex-1 truncate').children(repository.fullName),
						h.span.class('text-xs').children(repositoryStatus(repository, added)),
					],
				}).key(`${repository.connectionId}:${repository.repositoryId}`)
			}),
			!githubRepositoriesLoading && !githubError && githubMatches.length === 0
				? h.p
						.class(STATUS_CLASS)
						.children(
							githubRepositories.length === 0
								? 'No GitHub repositories available for this organization.'
								: 'No matching GitHub repositories.',
						)
				: undefined,
		],
	}).key(GROUP_GITHUB)
}

const pastedResults = (h: BodyHtml, command: CommandParts, view: ProjectRepositoryPickerView) =>
	view.pastedIdentity === undefined
		? undefined
		: CommandGroup(h, {
				group: GROUP_PASTED,
				heading: 'Git remote',
				children: [
					CommandItem(h, command, {
						value: 'pasted-remote',
						disabled: isAdded(view.stagedIdentities, view.query),
						children: [
							Icon(h, 'GitBranch', GitBranch),
							h.span
								.class('truncate')
								.children('Add ', view.pastedIdentity.split('/').slice(1).join('/')),
						],
					}),
				],
			}).key(GROUP_PASTED)

const placeholderOf = (view: ProjectRepositoryPickerView) => {
	if (!view.localDiscovery) {
		return 'organization/repository'
	}
	return view.locationRepositoryIdentities
		? '~/code or /path/to/repos'
		: '~/code, /path/to/repos, or organization/repository'
}

// The popover's body: a normal component under the owner, so the `Command` and the remote `Select`s it declares send their events here,
// and it forwards what the owner decides (search, picks, remotes) with `$.send`.
const ProjectRepositoryPickerBody = Html.component({
	name: 'ProjectRepositoryPickerBody',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ProjectRepositoryPickerBodyMessage,
	reads: { picker: ProjectRepositoryPicker },
	restore: false,
}).make({
	init: () => ({}),
	update: {
		UpdatedSearchInput: ($, { search }) => $.send(ProjectRepositoryPicker, Msg.UpdatedSearch({ search })),
		PickedCommandItem: ($, { value }) => $.send(ProjectRepositoryPicker, Msg.PickedItem({ value })),
		PickedRemoteChoice: ($, { path, remoteUrl }) =>
			$.send(ProjectRepositoryPicker, Msg.PickedRemote({ path, remoteUrl })),
		ClickedRetryDiscovery: ($) => $.send(ProjectRepositoryPicker, Msg.RequestedRetryDiscovery()),
	},
	view: (h) => {
		const view = h.reads.picker
		return CommandOwner(h, {
			props: { items: view.items, search: view.search, shouldFilter: false },
			onEmit: {
				Typed: ({ search }) => BodyMsg.UpdatedSearchInput({ search }),
				Picked: ({ value }) => BodyMsg.PickedCommandItem({ value }),
				Highlighted: () => undefined,
			},
			view: (command) =>
				CommandRoot(h, command, {
					class: 'h-auto rounded-none [&_[data-slot=command-input-wrapper]]:h-8 [&_[data-slot=command-input-wrapper]]:shrink-0 [&_[data-slot=command-item]]:rounded-none [&_[data-slot=command-item]]:py-1 [&_[data-slot=command-item]]:text-xs',
				})
					.attr('id', view.listId)
					.children(
						CommandInput(h, command, {
							ariaLabel: 'Search repositories',
							class: 'h-8 text-xs',
							placeholder: placeholderOf(view),
						}),
						CommandList(h, command, {
							class: 'min-h-0 max-h-[min(28rem,calc(var(--available-height)-2.5rem))] overscroll-contain',
							children: [
								view.feedback
									? h.p.attr('role', 'status').class(STATUS_CLASS).children(view.feedback)
									: undefined,
								view.path ? diskResults(h, command, view) : undefined,
								view.localDiscovery ? directoryResults(h, command, view) : undefined,
								!view.path && !view.locationRepositoryIdentities
									? githubResults(h, command, view)
									: undefined,
								pastedResults(h, command, view),
							],
						}),
					),
		})
	},
})

// The popup, drawn immediately before the trigger in the trigger's parent. It is `undefined` while the popover is closed or the picker disabled.
export const ProjectRepositoryPickerContent = <M>(h: Html.H<M>, picker: ProjectRepositoryPickerParts) =>
	picker.disabled
		? undefined
		: PopoverContent(h, picker.popover, {
				class: 'w-[max(60rem,var(--anchor-width))] max-w-[var(--available-width)] max-h-[var(--available-height)] overflow-hidden rounded-none p-0',
				children: [ProjectRepositoryPickerBody(h, { props: {} })],
			})
