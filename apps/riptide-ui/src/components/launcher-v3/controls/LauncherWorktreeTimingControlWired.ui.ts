import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { WorktreeTiming } from '@humanlayer/schemas/effect/taskconfiguration'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { RadioGroup, RadioGroupItem, RadioGroupRoot } from '@humanlayer/ui/components/radio-group.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { fuzzySearch } from '@humanlayer/ui/lib/fuzzy-search'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown, ChevronRight, GitBranch, LoaderCircle, Search, TriangleAlert } from 'lucide'

import { queryStream } from '@/effect-ui/query.ui'
import { useWorkspacePreferencesStore } from '@/hooks/stores/workspacePreferencesStore'
import { isColocatedHost } from '@/hooks/use-colocated.ui'
import { readWorkspaceConfig } from '@/integrations/desktop/workspace-config'
import { buildDirectoryPreferenceKey } from '@/lib/task-workspace-preferences'
import { isDesktop } from '@/lib/utils'
import { repoBasename } from '@/lib/workspace-config'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'
import {
	projectWorkspaceLaunch,
	resolveRememberedRepositorySelection,
	resolveWorkspaceReadState,
	type LauncherRepositorySelection,
	type LauncherRepositorySelectionPreference,
	type LauncherWorkspaceLaunchProjection,
	type LauncherWorkspaceReadState,
} from '@/modules/launcher-v3/launcher-v3-workspace'

// What the workspace resolution returns, and the pieces it was made of.
export interface LauncherV3Workspace {
	readonly directory: LauncherV3FormValues['directory']
	readonly hostId: LauncherV3FormValues['hostId']
	readonly isColocated: boolean
	readonly isInsideGitRepository: boolean | null
	readonly timing: LauncherV3FormValues['worktreeTiming']
	readonly readState: LauncherWorkspaceReadState
	readonly selection: LauncherRepositorySelection
	readonly projection: LauncherWorkspaceLaunchProjection
	readonly projectForTaskSlug: (taskSlug: string) => LauncherWorkspaceLaunchProjection
}

const readWorkspaceSnapshot = async (directory: string) => {
	const [repo, local] = await Promise.all([
		readWorkspaceConfig(directory, 'repo'),
		readWorkspaceConfig(directory, 'local'),
	])
	return {
		readState: resolveWorkspaceReadState({
			directory,
			repoContent: repo.content,
			localContent: local.content,
			selectedRepository: repo.selectedRepository,
		}),
		isInsideGitRepository: repo.isInsideGitRepository,
	}
}

export type LauncherV3WorkspaceSnapshot = Awaited<ReturnType<typeof readWorkspaceSnapshot>>

// The hook's `useQuery` as a Stream of the snapshot (undefined until it loads, and while there is no directory or no desktop shell); the query is the hook's own (same key), so the cache is shared.
//   Subscription.make('workspace-snapshot', [directory], ([directory]) => launcherV3WorkspaceSnapshotStream(directory).pipe(Stream.map(toMessage)))
export const launcherV3WorkspaceSnapshotStream = (
	directory: string,
): Stream.Stream<LauncherV3WorkspaceSnapshot | undefined> =>
	queryStream({
		queryKey: ['launcher-v3-workspace-snapshot', directory],
		queryFn: () => readWorkspaceSnapshot(directory),
		enabled: Boolean(directory) && isDesktop(),
	}).pipe(
		Stream.map((result) => result.data),
		Stream.changesWith((left, right) => Object.is(left, right)),
	)

// The key the hook's `useWorkspacePreferencesStore` selector looked the remembered selection up by.
export const launcherV3PreferenceKey = (
	hostId: LauncherV3FormValues['hostId'],
	directory: LauncherV3FormValues['directory'],
): string | null => (hostId && directory ? buildDirectoryPreferenceKey(hostId, directory) : null)

// The hook's `useWorkspacePreferencesStore((state) => ...)` as a Stream of the remembered selection (null for none).
//   Subscription.make('remembered-selection', [key], ([key]) => launcherV3RememberedSelectionStream(key).pipe(Stream.map(toMessage)))
export const launcherV3RememberedSelectionStream = (
	preferenceKey: string | null,
): Stream.Stream<LauncherRepositorySelectionPreference | null> =>
	zustandStream(useWorkspacePreferencesStore, (state) =>
		preferenceKey ? (state.launcherRepositorySelectionsByKey[preferenceKey] ?? null) : null,
	)

// What the hook read: the form's values (`useWatch`), the local host id (`localHostIdStream`), the remembered selection and the snapshot.
export interface LauncherV3WorkspaceInput {
	readonly directory: LauncherV3FormValues['directory']
	readonly hostId: LauncherV3FormValues['hostId']
	readonly slug: LauncherV3FormValues['slug']
	readonly timing: LauncherV3FormValues['worktreeTiming']
	readonly excluded: LauncherV3FormValues['excludedRepositoryLocalPaths']
	readonly defaultRepository: LauncherV3FormValues['defaultLaunchRepositoryLocalPath']
	readonly localHostId: string | null
	readonly rememberedSelection: LauncherRepositorySelectionPreference | null
	readonly snapshot: LauncherV3WorkspaceSnapshot | undefined
}

// The rest of `useLauncherV3Workspace`: pure, so call it in `view` or `update`.
export const resolveLauncherV3Workspace = (input: LauncherV3WorkspaceInput): LauncherV3Workspace => {
	const { directory, hostId, slug, timing, excluded, defaultRepository, rememberedSelection, snapshot } = input
	const isColocated = isColocatedHost(input.localHostId, hostId)
	const readState =
		!directory || !isDesktop()
			? resolveWorkspaceReadState({ directory, repoContent: null, localContent: null })
			: (snapshot?.readState ?? { status: 'loading' as const })
	const selection =
		readState.status === 'ready'
			? resolveRememberedRepositorySelection(
					readState.snapshot,
					{
						excludedLocalPaths: new Set(excluded),
						defaultLaunchRepositoryLocalPath: defaultRepository,
					},
					rememberedSelection,
				)
			: { excludedLocalPaths: new Set(excluded), defaultLaunchRepositoryLocalPath: defaultRepository }
	const isInsideGitRepository = isColocated ? (snapshot?.isInsideGitRepository ?? null) : true
	const projectForTaskSlug = (taskSlug: string) =>
		projectWorkspaceLaunch({
			timing,
			readState,
			selection,
			desktopAvailable: isDesktop(),
			isInsideGitRepository,
			directory,
			taskSlug,
		})
	const projection = projectForTaskSlug(slug)
	return {
		directory,
		hostId,
		isColocated,
		isInsideGitRepository,
		timing,
		readState,
		selection,
		projection,
		projectForTaskSlug,
	}
}

const WORKTREE_TIMING_DESCRIPTIONS: Record<WorktreeTiming, string> = {
	now: 'Create before the first session',
	later: 'Create before implementation',
	never: 'Use the selected directory',
}

const TIMING_OPTIONS = ['now', 'later', 'never'] as const

const isWorktreeTiming = (value: string): value is WorktreeTiming =>
	value === 'now' || value === 'later' || value === 'never'

function worktreeTimingLabel(value: WorktreeTiming, repositoryCount: number): string {
	const noun = repositoryCount === 1 ? 'Worktree' : 'Worktrees'
	if (value === 'now') {
		return `${noun} now`
	}
	if (value === 'later') {
		return `${noun} later`
	}
	return `No ${noun.toLowerCase()}`
}

export const LauncherWorktreeTimingControlProps = Schema.Struct({
	value: Schema.Literals(['now', 'later', 'never']),
	repositoryCount: Schema.Number,
	blocked: Schema.optional(Schema.Boolean),
	worktreeOptionsDisabled: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherWorktreeTimingControlMessage = UiSchema.TaggedEnum({
	PickedWorktreeTiming: { value: Schema.String },
	RequestedCloseWorktreeTimingMenu: {},
})

export const LauncherWorktreeTimingControlEvents = UiSchema.TaggedEnum({
	Picked: { value: Schema.Literals(['now', 'later', 'never']) },
	Blurred: {},
})

// The timing dropdown: `Picked` is the React `onChange`, `Blurred` its `onBlur` (the menu closing).
export const LauncherWorktreeTimingControl = Html.component({
	name: 'LauncherWorktreeTimingControl',
	props: LauncherWorktreeTimingControlProps,
	model: Schema.Struct({}),
	message: LauncherWorktreeTimingControlMessage,
	events: LauncherWorktreeTimingControlEvents,
}).make({
	init: () => ({}),
	update: {
		PickedWorktreeTiming: ($, { value }) =>
			isWorktreeTiming(value) ? $.emit(LauncherWorktreeTimingControlEvents.Picked({ value })) : $.model,
		RequestedCloseWorktreeTimingMenu: ($) => $.emit(LauncherWorktreeTimingControlEvents.Blurred()),
	},
	view: (h) => {
		const { value, repositoryCount } = h.props
		const blocked = h.props.blocked ?? false
		const worktreeOptionsDisabled = h.props.worktreeOptionsDisabled ?? false
		const disabled = h.props.disabled ?? false
		const selectedLabel = worktreeTimingLabel(value, repositoryCount)

		return DropdownMenu(h, {
			props: {
				items: TIMING_OPTIONS.map((option) => ({
					value: option,
					label: worktreeTimingLabel(option, repositoryCount),
					disabled: worktreeOptionsDisabled && option !== 'never',
					checked: option === value,
				})),
				align: 'start',
				// Radix slides a popup that overflows along the trigger's edge; the kit would flip its alignment.
				collisionAvoidance: { align: 'shift', fallbackAxisSide: 'none' },
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => LauncherWorktreeTimingControlMessage.RequestedCloseWorktreeTimingMenu(),
				Picked: ({ value: picked }) =>
					LauncherWorktreeTimingControlMessage.PickedWorktreeTiming({ value: picked }),
			},
			// A view draws one node, and Radix's trigger and portalled content are two: this `contents` wrapper is the kit's forced one, as for a submenu.
			view: (menu) =>
				h.div.class('contents').children(
					DropdownMenuContent(h, menu, {
						ariaLabel: 'Workspace timing',
						class: 'w-72',
						children: [
							DropdownMenuLabel(h, {
								class: 'font-mono text-[10px] font-normal uppercase tracking-wider text-muted-foreground',
							}).children('When should the workspace be created?'),
							DropdownMenuRadioGroup(h, menu).children(
								TIMING_OPTIONS.map((option) =>
									DropdownMenuRadioItem(h, menu, {
										value: option,
										checked: option === value,
										class: 'items-start py-2',
										children: [
											h.span
												.class('flex min-w-0 flex-col')
												.children(
													h.span.children(worktreeTimingLabel(option, repositoryCount)),
													h.span
														.class('text-xs font-normal text-muted-foreground')
														.children(WORKTREE_TIMING_DESCRIPTIONS[option]),
												),
										],
									}).key(option),
								),
							),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, {
							type: 'button',
							variant: 'ghost',
							size: 'sm',
							class: cn(
								'h-7 gap-1.5 px-2 text-xs text-foreground hover:text-accent data-[state=open]:border-accent data-[state=open]:bg-accent/10 data-[state=open]:text-accent',
								blocked &&
									'border-[var(--terminal-warning)] bg-[var(--terminal-warning)]/15 text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)]/25 hover:text-[var(--terminal-warning)] data-[state=open]:border-[var(--terminal-warning)] data-[state=open]:bg-[var(--terminal-warning)]/25 data-[state=open]:text-[var(--terminal-warning)]',
							),
						})
							.disabled(disabled)
							.attr(
								'aria-label',
								`Workspace timing: ${selectedLabel}${blocked ? ' (configuration required)' : ''}`,
							),
						{ disabled },
					)
						// Radix's trigger sets no `data-disabled` here: the Button's own `disabled` does the work.
						.attr('data-disabled', undefined)
						.children(
							blocked
								? Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-3.5 shrink-0' })
								: Icon(h, 'GitBranch', GitBranch, { class: 'size-3.5 shrink-0' }),
							h.span.class('group-data-[density=minimal]/tray:hidden').children(selectedLabel),
							Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5 shrink-0 opacity-50' }),
						),
				),
		})
	},
})

// The form's `worktreeTiming` value comes in as `timing`; a pick is `onChangeTiming` and the menu closing is `onBlurTiming`. `workspace` is `resolveLauncherV3Workspace(...)`.
export const LauncherWorktreeTimingControlWired = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly timing: WorktreeTiming
		readonly workspace: LauncherV3Workspace
		readonly disabled?: boolean | undefined
		readonly onChangeTiming: (timing: WorktreeTiming) => Msg
		readonly onBlurTiming?: Msg | undefined
	},
) => {
	const { workspace } = input
	const repositoryCount =
		workspace.readState.status === 'ready'
			? workspace.readState.snapshot.repositoryLocalPaths.length - workspace.selection.excludedLocalPaths.size
			: 1
	const worktreeOptionsDisabled =
		workspace.isInsideGitRepository === false &&
		workspace.readState.status === 'ready' &&
		workspace.readState.snapshot.source === 'implicit-default'
	return LauncherWorktreeTimingControl(h, {
		key: input.key,
		props: {
			value: worktreeOptionsDisabled ? 'never' : input.timing,
			repositoryCount,
			blocked: workspace.projection.kind === 'blocked' && workspace.timing === 'now',
			worktreeOptionsDisabled,
			disabled: input.disabled,
		},
		onEmit: {
			Picked: ({ value }) => input.onChangeTiming(value),
			Blurred: () => input.onBlurTiming,
		},
	})
}

export const LauncherWorkspaceDrawerProps = Schema.Struct({
	workspace: opaque<LauncherV3Workspace>(),
	// The form's `defaultLaunchRepositoryLocalPath` value: a change that leaves it as it is is not reported.
	defaultRepository: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

// `initialDirectory` is the directory the drawer mounted with (it never scrolls for that one); `lastScrolledDirectory` the one it last scrolled into view for.
export const LauncherWorkspaceDrawerModel = Schema.Struct({
	isOpen: Schema.Boolean,
	searchQuery: Schema.String,
	initialDirectory: Schema.String,
	lastScrolledDirectory: Schema.NullOr(Schema.String),
})

export const LauncherWorkspaceDrawerMessage = UiSchema.TaggedEnum({
	ToggledWorkspaceDrawer: { open: Schema.Boolean },
	UpdatedFilterInput: { value: Schema.String },
	ToggledRepositoryIncluded: { localPath: Schema.String },
	ToggledAllRepositoriesIncluded: { selected: Schema.Boolean },
	PickedDefaultRepository: { localPath: Schema.String },
	ScrolledToDirectory: { directory: Schema.String },
})

export const LauncherWorkspaceDrawerEvents = UiSchema.TaggedEnum({
	ChangedExcludedRepositories: { localPaths: Schema.Array(Schema.String) },
	ChangedDefaultRepository: { localPath: Schema.NullOr(Schema.String) },
})

// The store's `setLauncherRepositorySelection`, which the hook's `persistSelection` called.
const RememberLauncherRepositorySelection = Command.make(
	'app/launcherV3/RememberLauncherRepositorySelection',
	{
		args: {
			hostId: Schema.String,
			directory: Schema.String,
			repositoryLocalPaths: Schema.Array(Schema.String),
			excludedLocalPaths: Schema.Array(Schema.String),
			defaultLaunchRepositoryLocalPath: Schema.NullOr(Schema.String),
		},
	},
	({ hostId, directory, repositoryLocalPaths, excludedLocalPaths, defaultLaunchRepositoryLocalPath }) =>
		Effect.sync(() => {
			useWorkspacePreferencesStore.getState().setLauncherRepositorySelection(hostId, directory, {
				repositoryLocalPaths,
				excludedLocalPaths,
				defaultLaunchRepositoryLocalPath,
			})
			return Component.noop
		}),
)

// React's ref callback on the drawer: scroll it into view once per directory change.
const ScrollWorkspaceDrawerIntoView = Mount.make(
	'ScrollWorkspaceDrawerIntoView',
	{ args: { directory: Schema.String } },
	(node: HTMLElement, { directory }) =>
		Effect.sync(() => {
			requestAnimationFrame(() => node.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
			return directory
		}),
)

const readySnapshotOf = (workspace: LauncherV3Workspace) =>
	workspace.readState.status === 'ready' ? workspace.readState.snapshot : null

export const LauncherWorkspaceDrawerWired = Html.component({
	name: 'LauncherWorkspaceDrawerWired',
	props: LauncherWorkspaceDrawerProps,
	model: LauncherWorkspaceDrawerModel,
	message: LauncherWorkspaceDrawerMessage,
	events: LauncherWorkspaceDrawerEvents,
}).make({
	init: ({ props }) => ({
		isOpen: false,
		searchQuery: '',
		initialDirectory: props.workspace.directory,
		lastScrolledDirectory: null,
	}),
	update: {
		ToggledWorkspaceDrawer: ($, { open }) =>
			$.evolve({ isOpen: open, searchQuery: open ? $.model.searchQuery : '' }),
		UpdatedFilterInput: ($, { value }) => $.evolve({ searchQuery: value }),
		ScrolledToDirectory: ($, { directory }) => $.evolve({ lastScrolledDirectory: directory }),
		ToggledRepositoryIncluded: ($, { localPath }) => {
			const { workspace, defaultRepository } = $.props
			const snapshot = readySnapshotOf(workspace)
			if (snapshot === null) {
				return $.model
			}
			const next = new Set(workspace.selection.excludedLocalPaths)
			if (next.has(localPath)) {
				next.delete(localPath)
			} else {
				next.add(localPath)
			}
			const currentDefault = workspace.selection.defaultLaunchRepositoryLocalPath
			const nextDefault = next.has(localPath) && currentDefault === localPath ? null : currentDefault
			const emitted = $.emit(LauncherWorkspaceDrawerEvents.ChangedExcludedRepositories({ localPaths: [...next] }))
			const reported =
				nextDefault === defaultRepository
					? emitted
					: emitted.emit(LauncherWorkspaceDrawerEvents.ChangedDefaultRepository({ localPath: nextDefault }))
			if (!workspace.hostId || !workspace.directory) {
				return reported
			}
			return reported.run(
				RememberLauncherRepositorySelection.make({
					hostId: workspace.hostId,
					directory: workspace.directory,
					repositoryLocalPaths: snapshot.repositoryLocalPaths,
					excludedLocalPaths: [...next],
					defaultLaunchRepositoryLocalPath: nextDefault,
				}),
			)
		},
		ToggledAllRepositoriesIncluded: ($, { selected }) => {
			const { workspace } = $.props
			const snapshot = readySnapshotOf(workspace)
			if (snapshot === null) {
				return $.model
			}
			const next = new Set(selected ? [] : snapshot.repositoryLocalPaths)
			const nextDefault = selected ? workspace.selection.defaultLaunchRepositoryLocalPath : null
			const emitted = $.emit(LauncherWorkspaceDrawerEvents.ChangedExcludedRepositories({ localPaths: [...next] }))
			const reported = selected
				? emitted
				: emitted.emit(LauncherWorkspaceDrawerEvents.ChangedDefaultRepository({ localPath: null }))
			if (!workspace.hostId || !workspace.directory) {
				return reported
			}
			return reported.run(
				RememberLauncherRepositorySelection.make({
					hostId: workspace.hostId,
					directory: workspace.directory,
					repositoryLocalPaths: snapshot.repositoryLocalPaths,
					excludedLocalPaths: [...next],
					defaultLaunchRepositoryLocalPath: nextDefault,
				}),
			)
		},
		PickedDefaultRepository: ($, { localPath }) => {
			const { workspace } = $.props
			const snapshot = readySnapshotOf(workspace)
			if (snapshot === null) {
				return $.model
			}
			const emitted = $.emit(LauncherWorkspaceDrawerEvents.ChangedDefaultRepository({ localPath }))
			if (!workspace.hostId || !workspace.directory) {
				return emitted
			}
			return emitted.run(
				RememberLauncherRepositorySelection.make({
					hostId: workspace.hostId,
					directory: workspace.directory,
					repositoryLocalPaths: snapshot.repositoryLocalPaths,
					excludedLocalPaths: [...workspace.selection.excludedLocalPaths],
					defaultLaunchRepositoryLocalPath: localPath,
				}),
			)
		},
	},
	view: (h, model) => {
		const { workspace } = h.props
		const disabled = h.props.disabled
		const trimmedQuery = model.searchQuery.trim()
		if (workspace.projection.kind === 'in-place') {
			return h.div
				.class('mt-2 text-xs text-muted-foreground')
				.attr('role', 'status')
				.children(
					'The selected directory is not inside a Git repository. The task will run directly in this directory.',
				)
		}
		if (workspace.timing !== 'now') {
			return h.text('')
		}
		if (workspace.readState.status === 'loading') {
			return h.div
				.class('mt-2 flex items-center gap-2 text-xs text-muted-foreground')
				.attr('role', 'status')
				.children(
					Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3 animate-spin' }),
					'Reading workspace configuration...',
				)
		}
		if (workspace.readState.status === 'error') {
			return h.div
				.class(
					'mt-2 flex items-start gap-2 border-l-2 border-[var(--terminal-warning)] bg-[var(--terminal-warning)]/5 px-3 py-2 font-mono text-xs text-[var(--terminal-warning)]',
				)
				.attr('role', 'alert')
				.children(
					h.span.class('shrink-0').children('Workspace config is invalid:'),
					h.span
						.class('min-w-0 break-words')
						.children(`${workspace.readState.file} could not be parsed. ${workspace.readState.message}`),
				)
		}
		const { snapshot } = workspace.readState
		const repos = snapshot.config.repos
		const filteredRepos = trimmedQuery
			? fuzzySearch(repos, trimmedQuery, { keys: ['localPath', 'description'] }).map((match) => match.item)
			: repos
		const includedRepos = repos.filter((repo) => !workspace.selection.excludedLocalPaths.has(repo.localPath))
		const includedCount = includedRepos.length
		const repositoryNames = includedRepos
			.map((repo) => repoBasename(repo.localPath, workspace.directory))
			.join(', ')
		const aggregateState: 'none' | 'some' | 'all' = aggregateStateOf(
			includedCount,
			snapshot.repositoryLocalPaths.length,
		)
		const multiple = snapshot.repositoryLocalPaths.length > 1
		const section = h.section
			.class('mt-2 border border-border/60 bg-foreground/5 font-mono text-xs')
			.attr('aria-label', 'Workspace setup')
		const scrolled =
			workspace.directory === model.initialDirectory || workspace.directory === model.lastScrolledDirectory
				? section
				: section.onMount(
						ScrollWorkspaceDrawerIntoView({ directory: workspace.directory }).pipe(
							Mount.map((directory) => LauncherWorkspaceDrawerMessage.ScrolledToDirectory({ directory })),
						),
					)

		return Collapsible(h, {
			props: { open: model.isOpen, disabled: snapshot.repositoryLocalPaths.length <= 1 },
			onEmit: { Toggled: ({ open }) => LauncherWorkspaceDrawerMessage.ToggledWorkspaceDrawer({ open }) },
			view: (collapsible) =>
				CollapsibleRoot(collapsible, scrolled)
					// Radix's root takes no `disabled`: only the trigger's button is disabled.
					.attr('data-disabled', undefined)
					.children(
						CollapsibleTrigger(
							collapsible,
							h.button
								.attr(
									'aria-label',
									snapshot.source === 'implicit-default'
										? 'No workspace config found - using this repository.'
										: `Workspace setup: ${repositoryNames || 'no repositories selected'}. ${includedCount} of ${snapshot.repositoryLocalPaths.length} repositories included.`,
								)
								.class(
									'group flex w-full items-center justify-between gap-3 p-3 text-left text-muted-foreground enabled:hover:bg-muted/30',
								),
						)
							.attr('data-disabled', undefined)
							.children(
								snapshot.source === 'implicit-default'
									? h.span.children('No workspace config found - using this repository.')
									: h.span
											.class('flex min-w-0 flex-1 items-baseline gap-2')
											.children(
												h.span.class('shrink-0').children('Workspace setup'),
												h.span
													.class('truncate')
													.attr('title', repositoryNames)
													.children(repositoryNames),
											),
								multiple
									? h.span
											.class('flex shrink-0 items-center gap-2 uppercase tracking-wider')
											.children(
												h.span.children(
													`${includedCount} of ${snapshot.repositoryLocalPaths.length}`,
												),
												h.span.children('Include · Default'),
												Icon(h, 'ChevronRight', ChevronRight, {
													class: 'size-3 transition-transform group-data-[state=open]:rotate-90',
												}),
											)
									: null,
							),
						multiple
							? CollapsibleContent(collapsible, h.div.class('px-3 pb-3'))
									?.attr('data-disabled', undefined)
									.children(
										model.isOpen
											? [
													repos.length >= 6
														? h.div
																.class('relative mt-3 border-t border-border/40 pt-3')
																.children(
																	Icon(h, 'Search', Search, {
																		class: 'pointer-events-none absolute left-2 top-[1.15rem] size-3 text-muted-foreground',
																	}),
																	Input(h, { class: 'h-7 pl-7 text-xs' })
																		.value(model.searchQuery)
																		.attrs({
																			placeholder:
																				'Filter by name or description',
																			'aria-label': 'Filter repositories',
																		})
																		.on('input', ({ value }) =>
																			LauncherWorkspaceDrawerMessage.UpdatedFilterInput(
																				{ value },
																			),
																		),
																)
														: null,
													h.label
														.class(
															'mt-2 flex cursor-pointer items-center gap-2 border-t border-border/40 py-2 text-muted-foreground hover:text-foreground',
														)
														.children(
															Checkbox(h, {
																key: 'select-all',
																checked: checkedOfAggregate(aggregateState),
																disabled,
																onCheckedChange: () =>
																	LauncherWorkspaceDrawerMessage.ToggledAllRepositoriesIncluded(
																		{
																			selected: aggregateState !== 'all',
																		},
																	),
															}),
															h.span.children(
																aggregateState === 'all'
																	? 'Deselect all'
																	: 'Select all',
															),
															h.span
																.class('ml-auto text-[10px] uppercase tracking-wider')
																.children('Sessions launch here by default'),
														),
													RadioGroup(h, {
														props: {
															value:
																workspace.selection.defaultLaunchRepositoryLocalPath ??
																'',
															items: filteredRepos.map((repo) => ({
																value: repo.localPath,
																disabled:
																	disabled === true ||
																	workspace.selection.excludedLocalPaths.has(
																		repo.localPath,
																	),
															})),
														},
														onEmit: {
															Picked: ({ value }) =>
																LauncherWorkspaceDrawerMessage.PickedDefaultRepository({
																	localPath: value,
																}),
														},
														view: (radioGroup) =>
															RadioGroupRoot(h, radioGroup, {
																class: 'scrollbar-hide block max-h-48 divide-y divide-border/40 overflow-y-auto border-t border-border/40',
															}).children(
																filteredRepos.map((repo) => {
																	const included =
																		!workspace.selection.excludedLocalPaths.has(
																			repo.localPath,
																		)
																	const radioId = `launcher-v3-default-repository-${repo.localPath}`
																	return h.div
																		.key(repo.localPath)
																		.class(
																			'flex items-center gap-3 py-2.5 hover:bg-muted/30',
																		)
																		.children(
																			h.label
																				.class(
																					'flex min-w-0 flex-1 cursor-pointer items-center gap-2',
																				)
																				.children(
																					Checkbox(h, {
																						key: repo.localPath,
																						checked: included,
																						disabled,
																						onCheckedChange: () =>
																							LauncherWorkspaceDrawerMessage.ToggledRepositoryIncluded(
																								{
																									localPath:
																										repo.localPath,
																								},
																							),
																					}),
																					h.span
																						.class('min-w-0 truncate')
																						.attr(
																							'title',
																							repo.description ??
																								repo.localPath,
																						)
																						.children(
																							repo.description ??
																								repo.localPath,
																							' ',
																							h.span
																								.class(
																									'text-muted-foreground',
																								)
																								.children(
																									repo.localPath,
																								),
																						),
																				),
																			h.label
																				.attr('for', radioId)
																				.class(
																					'flex shrink-0 cursor-pointer items-center gap-2 text-muted-foreground',
																				)
																				.children(
																					RadioGroupItem(h, radioGroup, {
																						value: repo.localPath,
																						id: radioId,
																					}),
																					h.span
																						.class('sr-only')
																						.children(
																							'Sessions launch here by default',
																						),
																				),
																		)
																}),
															),
													}),
													filteredRepos.length === 0
														? h.p
																.class(
																	'border-t border-border/40 py-3 text-muted-foreground',
																)
																.children(`No repositories match “${trimmedQuery}”`)
														: null,
												]
											: [],
									)
							: null,
						workspace.projection.kind === 'blocked'
							? h.p
									.class('px-3 pb-3 text-[var(--terminal-warning)]')
									.attr('role', 'alert')
									.children(workspace.projection.reason.message)
							: null,
					),
		})
	},
})

function aggregateStateOf(includedCount: number, total: number): 'none' | 'some' | 'all' {
	if (includedCount === 0) {
		return 'none'
	}
	return includedCount === total ? 'all' : 'some'
}

function checkedOfAggregate(aggregateState: 'none' | 'some' | 'all'): boolean | 'indeterminate' {
	if (aggregateState === 'all') {
		return true
	}
	return aggregateState === 'some' ? 'indeterminate' : false
}
